import { readFileSync } from "node:fs";
import ts from "typescript";
import { interpolate } from "./i18n";

const sources = [
  "../features/settings/external-approvals.tsx",
  "../features/chat/model/start-model.ts",
  "../features/vault/detail-parts.tsx",
  "../features/vault/model/entries.ts",
];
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
      ts.isIdentifier(node.expression) &&
      node.expression.text === "t"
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
const supplied = new Map<string, Record<string, string>[]>();
for (const path of sources)
  for (const [key, uses] of substitutionUses(readFileSync(new URL(path, import.meta.url), "utf8")))
    supplied.set(key, [...(supplied.get(key) ?? []), ...uses]);
export function renderedGlossaryText(
  entry: { catalog: string; key: string; text: string },
  uses = supplied,
) {
  return entry.catalog === "cockpit"
    ? (uses.get(entry.key) ?? [{}]).map((values) => interpolate(entry.text, values)).join("\n")
    : entry.text;
}
