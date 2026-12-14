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
    if (node.kind === ts.SyntaxKind.AnyKeyword || node.kind === ts.SyntaxKind.UnknownKeyword) {
      report(node, `Use a concrete type instead of '${node.getText(source)}'.`);
    }
    if (ts.isInterfaceDeclaration(node)) {
      const isContract =
        (name.includes("/domain/port/") ||
          /^src\/modules\/shared\/infra\/(?:storage|client|logging|persistence)\/(?:model\/[^/]+|sqlite)\.ts$/.test(
            name,
          ) ||
          name === "src/app/watermark-feature.ts") &&
        node.members.some(
          (member) =>
            ts.isMethodSignature(member) ||
            (ts.isPropertySignature(member) && member.type && ts.isFunctionTypeNode(member.type)),
        );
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

function scan(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = resolve(directory, entry.name);
    if (entry.isDirectory()) scan(file);
    else if (/\.tsx?$/.test(entry.name)) check(file);
  }
}

for (const folder of ["src", "test"]) scan(resolve(root, folder));
for (const entry of readdirSync(root)) {
  if (/\.config\.ts$/.test(entry)) check(resolve(root, entry));
}
if (diagnostics.length) {
  console.error(diagnostics.join("\n"));
  process.exitCode = 1;
} else {
  console.log("TypeScript lint passed.");
}
