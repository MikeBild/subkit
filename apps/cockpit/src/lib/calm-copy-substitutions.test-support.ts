import { readFileSync } from "node:fs";
import ts from "typescript";
import { interpolate } from "./i18n";

const sources = [
  "../features/settings/external-approvals.tsx",
  "../features/chat/model/start-model.ts",
  "../features/vault/detail-parts.tsx",
  "../features/vault/model/entries.ts",
];
const supplied = new Map<string, Record<string, string>>();
for (const path of sources) {
  const source = ts.createSourceFile(
    path,
    readFileSync(new URL(path, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const record = (key: ts.Node | undefined, values: ts.Node | undefined) => {
    if (!key || !ts.isStringLiteral(key) || !values || !ts.isObjectLiteralExpression(values))
      return;
    const names = values.properties.flatMap((property) =>
      property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
        ? [property.name.text]
        : [],
    );
    supplied.set(key.text, Object.fromEntries(names.map((name) => [name, " "])));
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
}
export function renderedGlossaryText(entry: { catalog: string; key: string; text: string }) {
  return entry.catalog === "cockpit"
    ? interpolate(entry.text, supplied.get(entry.key) ?? {})
    : entry.text;
}
