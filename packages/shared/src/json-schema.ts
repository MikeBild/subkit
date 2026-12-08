const SCHEMA_MAP_KEYS = new Set(["properties", "patternProperties", "$defs", "definitions"]);
const SCHEMA_DATA_KEYS = new Set(["const", "enum", "default", "examples"]);

export function stripPropertyNames(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripPropertyNames);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === "propertyNames") continue;
    if (SCHEMA_DATA_KEYS.has(key)) {
      out[key] = value;
      continue;
    }
    if (SCHEMA_MAP_KEYS.has(key) && value && typeof value === "object" && !Array.isArray(value)) {
      out[key] = Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([name, sub]) => [
          name,
          stripPropertyNames(sub),
        ]),
      );
      continue;
    }
    out[key] = stripPropertyNames(value);
  }
  return out;
}

const SCHEMA_SINGLE_KEYS = new Set([
  "items",
  "additionalItems",
  "additionalProperties",
  "unevaluatedItems",
  "unevaluatedProperties",
  "contains",
  "propertyNames",
  "not",
  "if",
  "then",
  "else",
  "contentSchema",
]);
const SCHEMA_LIST_KEYS = new Set(["anyOf", "oneOf", "allOf", "prefixItems", "items"]);
const SCHEMA_TOOL_MAP_KEYS = new Set([...SCHEMA_MAP_KEYS, "dependentSchemas", "dependencies"]);
const TYPE_BLOCKING_KEYS = ["anyOf", "oneOf", "allOf", "not", "$ref"];

type SchemaNode = Record<string, unknown>;

function isSchemaNode(value: unknown): value is SchemaNode {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sameJson(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => sameJson(item, right[index]));
  }
  if (!isSchemaNode(left) || !isSchemaNode(right)) return false;
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  return leftKeys.every((key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]));
}

function jsonTypeOf(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  if (typeof value === "string" || typeof value === "boolean" || typeof value === "object")
    return typeof value;
  return null;
}

function enumType(values: unknown[]): string | null {
  const types = new Set(values.map(jsonTypeOf));
  if (types.size === 0 || types.has(null)) return null;
  if (types.size === 2 && types.has("integer") && types.has("number")) return "number";
  return types.size === 1 ? ([...types][0] ?? null) : null;
}

function uniqueValues(values: unknown[]): unknown[] {
  const out: unknown[] = [];
  for (const value of values) if (!out.some((seen) => sameJson(seen, value))) out.push(value);
  return out;
}

function normalizeChildren(node: SchemaNode): SchemaNode {
  const out: SchemaNode = {};
  for (const [key, value] of Object.entries(node)) {
    if (SCHEMA_DATA_KEYS.has(key)) out[key] = value;
    else if (SCHEMA_TOOL_MAP_KEYS.has(key) && isSchemaNode(value))
      out[key] = Object.fromEntries(
        Object.entries(value).map(([name, sub]) => [name, normalizeProviderToolSchema(sub)]),
      );
    else if (SCHEMA_LIST_KEYS.has(key) && Array.isArray(value))
      out[key] = value.map(normalizeProviderToolSchema);
    else if (SCHEMA_SINGLE_KEYS.has(key)) out[key] = normalizeProviderToolSchema(value);
    else out[key] = value;
  }
  return out;
}

function constToEnum(node: SchemaNode): void {
  if (!Object.hasOwn(node, "const")) return;
  const value = node.const;
  delete node.const;
  node.enum = Array.isArray(node.enum)
    ? node.enum.filter((candidate) => sameJson(candidate, value))
    : [value];
}

function enumBranch(branch: unknown): { type: string; values: unknown[] } | null {
  if (!isSchemaNode(branch)) return null;
  if (!Object.keys(branch).every((key) => key === "enum" || key === "type")) return null;
  if (typeof branch.type !== "string" || !Array.isArray(branch.enum)) return null;
  return { type: branch.type, values: branch.enum };
}

function collapseEnumAnyOf(node: SchemaNode): void {
  if (!Array.isArray(node.anyOf) || node.anyOf.length === 0) return;
  if (Object.hasOwn(node, "enum")) return;
  const branches = node.anyOf.map(enumBranch);
  const first = branches[0];
  if (!first || branches.some((branch) => !branch || branch.type !== first.type)) return;
  if (node.type !== undefined && node.type !== first.type) return;
  delete node.anyOf;
  node.type = first.type;
  node.enum = uniqueValues(branches.flatMap((branch) => branch?.values ?? []));
}

function inferType(node: SchemaNode): void {
  if (Object.hasOwn(node, "type")) return;
  if (TYPE_BLOCKING_KEYS.some((key) => Object.hasOwn(node, key))) return;
  if (Array.isArray(node.enum)) {
    const type = enumType(node.enum);
    if (type) node.type = type;
    return;
  }
  if (Object.hasOwn(node, "properties") || Object.hasOwn(node, "required")) node.type = "object";
  else if (Object.hasOwn(node, "items") || Object.hasOwn(node, "prefixItems")) node.type = "array";
}

export function normalizeProviderToolSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(normalizeProviderToolSchema);
  if (!isSchemaNode(node)) return node;
  const out = normalizeChildren(node);
  constToEnum(out);
  collapseEnumAnyOf(out);
  inferType(out);
  return out;
}
