import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

export function auditTechnicalKeys(sources: string[]): Set<string> {
  const uses = new Map<string, boolean[]>();
  for (const source of sources) {
    const file = ts.createSourceFile(
      "audit.tsx",
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const rows = new Set<string>();
    const facts = new Set<string>();
    const walk = (node: ts.Node, visit: (node: ts.Node) => void) => {
      visit(node);
      ts.forEachChild(node, (child) => walk(child, visit));
    };
    walk(file, (node) => {
      if (!ts.isJsxSelfClosingElement(node) || node.tagName.getText(file) !== "TechDetail") return;
      for (const attr of node.attributes.properties) {
        if (
          !ts.isJsxAttribute(attr) ||
          attr.name.getText(file) !== "rows" ||
          !attr.initializer ||
          !ts.isJsxExpression(attr.initializer)
        )
          continue;
        const expression = attr.initializer.expression;
        if (!expression) continue;
        if (ts.isIdentifier(expression)) rows.add(expression.text);
        walk(expression, (child) => {
          if (
            !ts.isCallExpression(child) ||
            !ts.isPropertyAccessExpression(child.expression) ||
            child.expression.name.text !== "filter" ||
            !ts.isIdentifier(child.expression.expression)
          )
            return;
          const predicate = child.arguments[0];
          if (!predicate || !ts.isArrowFunction(predicate)) return;
          const parameter = predicate.parameters[0]?.name.getText(file);
          const body = predicate.body.getText(file);
          if (body === `${parameter}.tech` || body.startsWith(`${parameter}.tech &&`))
            facts.add(child.expression.expression.text);
        });
      }
    });
    walk(file, (node) => {
      if (!ts.isStringLiteral(node) || !node.text.startsWith("audit.")) return;
      let technicalFact = false;
      let technical = false;
      for (let parent: ts.Node | undefined = node.parent; parent; parent = parent.parent) {
        if (ts.isObjectLiteralExpression(parent)) {
          technicalFact = parent.properties.some(
            (property) =>
              ts.isPropertyAssignment(property) &&
              property.name.getText(file) === "tech" &&
              property.initializer.kind === ts.SyntaxKind.TrueKeyword,
          );
        }
        if (ts.isVariableDeclaration(parent)) {
          const name = parent.name.getText(file);
          technical = rows.has(name) || (facts.has(name) && technicalFact);
          break;
        }
      }
      const key = node.text;
      uses.set(key, [...(uses.get(key) ?? []), technical]);
    });
  }
  return new Set([...uses].filter(([, locations]) => locations.every(Boolean)).map(([key]) => key));
}

const sourceRoot = resolve(import.meta.dir, "..");
export const renderedAuditTechnicalKeys = auditTechnicalKeys(
  [...new Bun.Glob("**/*.{ts,tsx}").scanSync(sourceRoot)]
    .filter((path) => !/\.(test|test-support|stories)\.|fixtures|(?:^|\/)i18n(?:\/|\.)/.test(path))
    .map((path) => readFileSync(resolve(sourceRoot, path), "utf8"))
    .filter((source) => source.includes('"audit.')),
);
