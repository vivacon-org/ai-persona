import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript-ast";

const root = resolve(import.meta.dirname, "..");
const diagnostics = [];

function check(file) {
  const name = relative(root, file).replaceAll("\\", "/");
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);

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
    if (node.kind === ts.SyntaxKind.AnyKeyword || node.kind === ts.SyntaxKind.UnknownKeyword) {
      report(node, `Use a concrete type instead of '${node.getText(source)}'.`);
    }
    if (ts.isInterfaceDeclaration(node)) {
      const isContract = false;
      if (!isContract) report(node.name, "Use a type alias for data shapes.");
    }
    const isVariable = ts.isVariableDeclaration(node) && ts.isVariableDeclarationList(node.parent);
    const isLoopBinding =
      isVariable && (ts.isForOfStatement(node.parent.parent) || ts.isForInStatement(node.parent.parent));
    if (
      ((isVariable && !isLoopBinding) ||
        ts.isPropertyDeclaration(node) ||
        (ts.isParameter(node) && ts.isParameterPropertyDeclaration(node, node.parent))) &&
      !node.type
    ) {
      report(node.name, "Declare an explicit type after the variable or field name.");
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
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(entry.name)) {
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
