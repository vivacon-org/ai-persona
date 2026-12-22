import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript-ast";

const root = resolve(import.meta.dirname, "..");
const diagnostics = [];

/*
 * House TypeScript rules (see AGENTS.md "TypeScript strictness & naming"):
 * - No `any`. `unknown` is allowed; narrow it before use.
 * - Interfaces are for behavioural ports/adapters; data shapes use type aliases.
 * - Class fields and constructor parameter properties declare their type.
 * - Local variables and destructuring are inferred. A module-level exported
 *   `const` declares its type unless the initializer already states it: a
 *   literal, an `as const` expression, or a function/arrow whose parameters
 *   are all typed.
 * - Exported function declarations and public methods/getters of exported
 *   classes declare their return type.
 * - No inline `import("...")` type expressions; use a top-level `import type`.
 *   Dynamic `import()` calls (lazy loading) are fine.
 */
function hasModifier(node, kind) {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind);
}

function isSelfTyped(expression) {
  if (!expression) return false;
  if (ts.isParenthesizedExpression(expression)) return isSelfTyped(expression.expression);
  if (
    ts.isStringLiteralLike(expression) ||
    ts.isNumericLiteral(expression) ||
    ts.isBigIntLiteral(expression) ||
    expression.kind === ts.SyntaxKind.TrueKeyword ||
    expression.kind === ts.SyntaxKind.FalseKeyword ||
    expression.kind === ts.SyntaxKind.NullKeyword
  ) {
    return true;
  }
  if (ts.isPrefixUnaryExpression(expression)) return isSelfTyped(expression.operand);
  if (ts.isSatisfiesExpression(expression)) return true;
  if (ts.isAsExpression(expression)) return ts.isConstTypeReference(expression.type);
  if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) {
    return expression.parameters.every((parameter) => parameter.type);
  }
  return false;
}

function isExportedModuleConst(node) {
  const list = node.parent;
  const statement = list.parent;
  return (
    ts.isVariableStatement(statement) &&
    ts.isSourceFile(statement.parent) &&
    hasModifier(statement, ts.SyntaxKind.ExportKeyword) &&
    ts.isIdentifier(node.name)
  );
}

function isPublicMember(node) {
  return (
    !hasModifier(node, ts.SyntaxKind.PrivateKeyword) &&
    !hasModifier(node, ts.SyntaxKind.ProtectedKeyword) &&
    !ts.isPrivateIdentifier(node.name)
  );
}

function check(file) {
  const name = relative(root, file).replaceAll("\\", "/");
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  // `export type X = ReturnType<typeof fn>` makes fn's inferred return type the single source
  // of truth for X (e.g. Container in app/build.ts), so fn itself may omit its return type.
  const returnTypeSources = new Set(
    [...readFileSync(file, "utf8").matchAll(/export type \w+ = ReturnType<typeof (\w+)>/g)].map((match) => match[1]),
  );

  function report(node, message) {
    const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
    diagnostics.push(`${name}:${line + 1}:${character + 1} error ${message}`);
  }

  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "tr") {
      const key = node.arguments[0];
      if (key && hasInlineTranslationKey(key)) {
        report(key, "Use the generated I18N_KEYS constants instead of inline translation keys.");
      }
    }
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      report(node, "Use a concrete type (or 'unknown', narrowed before use) instead of 'any'.");
    }
    if (ts.isImportTypeNode(node)) {
      report(node, "Use a top-level 'import type' instead of an inline import(\"...\") type.");
    }
    if (ts.isInterfaceDeclaration(node)) {
      const isContract = false;
      if (!isContract) report(node.name, "Use a type alias for data shapes.");
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isVariableDeclarationList(node.parent) &&
      isExportedModuleConst(node) &&
      !node.type &&
      !isSelfTyped(node.initializer)
    ) {
      report(node.name, "Declare an explicit type on this exported constant.");
    }
    if (
      (ts.isPropertyDeclaration(node) ||
        (ts.isParameter(node) && ts.isParameterPropertyDeclaration(node, node.parent))) &&
      !node.type
    ) {
      report(node.name, "Declare an explicit type after the field name.");
    }
    if (
      ts.isFunctionDeclaration(node) &&
      node.body &&
      hasModifier(node, ts.SyntaxKind.ExportKeyword) &&
      !node.type &&
      !(node.name && returnTypeSources.has(node.name.text))
    ) {
      report(node.name ?? node, "Declare the return type of this exported function.");
    }
    if (
      (ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node)) &&
      node.body &&
      ts.isClassDeclaration(node.parent) &&
      hasModifier(node.parent, ts.SyntaxKind.ExportKeyword) &&
      isPublicMember(node) &&
      !node.type
    ) {
      report(node.name, "Declare the return type of this public method.");
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

function hasInlineTranslationKey(node) {
  if (ts.isConditionalExpression(node)) {
    return hasInlineTranslationKey(node.whenTrue) || hasInlineTranslationKey(node.whenFalse);
  }
  if (ts.isParenthesizedExpression(node)) return hasInlineTranslationKey(node.expression);
  return ts.isStringLiteralLike(node) || ts.isTemplateExpression(node);
}

function scan(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = resolve(directory, entry.name);
    // Cloudflare fixes the name of the _headers file.
    if (entry.name !== "_headers" && !/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(entry.name)) {
      const name = relative(root, file).replaceAll("\\", "/");
      diagnostics.push(`${name}:1:1 error Use lowercase kebab-case for client paths.`);
    }
    if (entry.isDirectory()) scan(file);
    else if (/\.tsx?$/.test(entry.name)) check(file);
  }
}

for (const folder of ["public", "scripts", "src", "test"]) scan(resolve(root, folder));
for (const entry of readdirSync(root)) {
  if (/\.config\.ts$/.test(entry)) check(resolve(root, entry));
}
if (diagnostics.length) {
  console.error(diagnostics.join("\n"));
  process.exitCode = 1;
} else {
  console.log("TypeScript lint passed.");
}
