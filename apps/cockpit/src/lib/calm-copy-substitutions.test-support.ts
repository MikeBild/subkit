import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";
import { interpolate } from "./i18n";

const sourceRoot = resolve(import.meta.dir, "..");
const sources = [...new Bun.Glob("**/*.{ts,tsx}").scanSync(sourceRoot)]
  .filter((path) => !/\.(test|test-support|stories)\.|fixtures|(?:^|\/)i18n(?:\/|\.)/.test(path))
  .map((path) => relative(import.meta.dir, resolve(sourceRoot, path)));
export function substitutionUses(text: string) {
  const supplied = new Map<string, Record<string, string>[]>();
  const source = ts.createSourceFile(
    "copy.tsx",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const record = (key: ts.Node | undefined, values: ts.Node | undefined) => {
    if (!key || !ts.isStringLiteral(key)) return;
    const names =
      values && ts.isObjectLiteralExpression(values)
        ? values.properties.flatMap((property) =>
            property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
              ? [property.name.text]
              : [],
          )
        : [];
    supplied.set(key.text, [
      ...(supplied.get(key.text) ?? []),
      Object.fromEntries(names.map((name) => [name, " "])),
    ]);
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ((ts.isIdentifier(node.expression) && node.expression.text === "t") ||
        (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "t"))
    )
      record(node.arguments[0], node.arguments[1]);
    if (ts.isObjectLiteralExpression(node)) {
      const value = (name: string) =>
        node.properties.find(
          (p): p is ts.PropertyAssignment =>
            ts.isPropertyAssignment(p) && p.name.getText(source) === name,
        )?.initializer;
      record(value("key"), value("values"));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return supplied;
}
export function productionSubstitutionUses(
  readSource = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8"),
) {
  const supplied = new Map<string, Record<string, string>[]>();
  for (const path of sources)
    for (const [key, uses] of substitutionUses(readSource(path)))
      supplied.set(key, [...(supplied.get(key) ?? []), ...uses]);
  return supplied;
}
const supplied = productionSubstitutionUses();
export function renderedGlossaryText(
  entry: { catalog: string; key: string; text: string },
  uses = supplied,
) {
  return entry.catalog === "cockpit"
    ? (uses.get(entry.key) ?? [{}]).map((values) => interpolate(entry.text, values)).join("\n")
    : entry.text;
}
