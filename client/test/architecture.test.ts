import { readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import ts from "typescript-ast";
import { describe, expect, it } from "vitest";

const sourceRoot: string = resolve(import.meta.dirname, "../src");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path: string = resolve(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function importsOf(file: string): string[] {
  const source: ts.SourceFile = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const imports: string[] = [];
  function visit(node: ts.Node): void {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      imports.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const specifier: ts.Expression | undefined = node.arguments[0];
      if (specifier && ts.isStringLiteralLike(specifier)) imports.push(specifier.text);
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)
    ) {
      imports.push(node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return imports;
}

function sourcePath(path: string): string {
  return relative(sourceRoot, path)
    .replaceAll("\\", "/")
    .replace(/\.tsx?$/, "");
}

function violationsFrom(file: string): string[] {
  const from: string = sourcePath(file);
  const fromFeature: string | undefined = /^features\/([^/]+)/.exec(from)?.[1];
  return importsOf(file).flatMap((specifier) => {
    if (specifier.startsWith("node:")) return [specifier];
    const target: string = specifier.startsWith("@/")
      ? sourcePath(resolve(sourceRoot, specifier.slice(2)))
      : specifier.startsWith(".")
        ? sourcePath(resolve(dirname(file), specifier))
        : specifier;
    const feature: RegExpExecArray | null = /^features\/([^/]+)(?:\/(.*))?$/.exec(target);
    if (target === "../../server" || target.startsWith("../../server/")) return [specifier];
    if (from.startsWith("shared/") && (feature || target.startsWith("app/") || target === "@watermark-tab"))
      return [specifier];
    if (fromFeature && target.startsWith("app/")) return [specifier];
    if (feature?.[1] === "watermark" && fromFeature !== "watermark") return [specifier];
    if (fromFeature && target === "@watermark-tab") return [specifier];
    if (fromFeature && feature?.[1] && feature[1] !== fromFeature && feature[2] && feature[2] !== "index")
      return [specifier];
    return [];
  });
}

describe("client architecture", () => {
  it("keeps shared code independent and uses only public feature entry points across features", () => {
    for (const file of sourceFiles(sourceRoot)) {
      expect(violationsFrom(file), sourcePath(file)).toEqual([]);
    }
  });
});
