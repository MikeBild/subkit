type Node = Record<string, unknown>;
type Rule = (node: Node, path: string, root: boolean) => string | null;

const MAP_KEYS = ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"];
const LIST_KEYS = ["anyOf", "oneOf", "allOf", "prefixItems", "items"];
const SINGLE_KEYS = [
  "items",
  "additionalItems",
  "additionalProperties",
  "contains",
  "not",
  "if",
  "then",
  "else",
];
const COMBINATORS = ["anyOf", "oneOf", "allOf", "not", "$ref"];

function isNode(value: unknown): value is Node {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function visit(node: unknown, path: string, onNode: (node: Node, path: string) => void): void {
  if (!isNode(node)) return;
  onNode(node, path);
  for (const key of MAP_KEYS) {
    const map = node[key];
    if (isNode(map))
      for (const [name, sub] of Object.entries(map)) visit(sub, `${path}/${key}/${name}`, onNode);
  }
  for (const key of LIST_KEYS) {
    const list = node[key];
    if (!Array.isArray(list)) continue;
    for (const [i, sub] of list.entries()) visit(sub, `${path}/${key}/${i}`, onNode);
  }
  for (const key of SINGLE_KEYS) if (isNode(node[key])) visit(node[key], `${path}/${key}`, onNode);
}

function singleEnumType(values: unknown[]): boolean {
  const types = new Set(
    values.map((value) =>
      value === null
        ? "null"
        : Array.isArray(value)
          ? "array"
          : typeof value === "number"
            ? "number"
            : typeof value,
    ),
  );
  return values.length > 0 && types.size === 1 && !types.has("null");
}

const rootObject: Rule = (node, path, root) =>
  root &&
  (node.type !== "object" || COMBINATORS.some((key) => key !== "not" && Object.hasOwn(node, key)))
    ? `${path || "/"}: root must be a plain object schema`
    : null;

const noDialect: Rule = (node, path) =>
  Object.hasOwn(node, "$schema") ? `${path}: $schema is not accepted` : null;

const noConst: Rule = (node, path) =>
  Object.hasOwn(node, "const") ? `${path}: const is not accepted` : null;

const noEnumOnlyAnyOf: Rule = (node, path) => {
  if (!Array.isArray(node.anyOf) || node.anyOf.length === 0) return null;
  const types = node.anyOf.map((branch) =>
    isNode(branch) &&
    Array.isArray(branch.enum) &&
    typeof branch.type === "string" &&
    Object.keys(branch).every((key) => key === "enum" || key === "type")
      ? branch.type
      : null,
  );
  return types.every((type) => type !== null && type === types[0])
    ? `${path}: anyOf of enum branches is not accepted`
    : null;
};

const typedNodes: Rule = (node, path) => {
  if (Object.hasOwn(node, "type")) return null;
  if (COMBINATORS.some((key) => Object.hasOwn(node, key))) return null;
  if (Array.isArray(node.enum) && singleEnumType(node.enum))
    return `${path}: enum without type is not accepted`;
  if (["properties", "required", "items", "prefixItems"].some((key) => Object.hasOwn(node, key)))
    return `${path}: structured node without type is not accepted`;
  return null;
};

export const STRICT_TOOL_PROFILES: Readonly<Record<string, readonly Rule[]>> = {
  gemini: [rootObject, noDialect, noConst, noEnumOnlyAnyOf, typedNodes],
  openrouter: [rootObject, noConst, noEnumOnlyAnyOf, typedNodes],
  "openai-compatible": [rootObject, noDialect, noConst, typedNodes],
  local: [rootObject, noConst, noEnumOnlyAnyOf, typedNodes],
};

export function strictProfileViolations(profile: string, schema: unknown): string[] {
  const rules = STRICT_TOOL_PROFILES[profile] ?? [];
  const violations: string[] = [];
  visit(schema, "", (node, path) => {
    for (const rule of rules) {
      const violation = rule(node, path, path === "");
      if (violation) violations.push(violation);
    }
  });
  return violations;
}
