export type JsonPrimitive = null | boolean | number | string;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };
export type PointerTokens = readonly string[];

const ESCAPE = /~[^01]|~$/;
const INDEX = /^(0|[1-9][0-9]*)$/;

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parsePointer(pointer: string): PointerTokens | null {
  if (pointer === "" || pointer === "/") return [];
  if (!pointer.startsWith("/")) return null;
  if (ESCAPE.test(pointer)) return null;
  return pointer
    .slice(1)
    .split("/")
    .map((token) => token.replaceAll("~1", "/").replaceAll("~0", "~"));
}

export function formatPointer(tokens: PointerTokens): string {
  if (tokens.length === 0) return "/";
  return `/${tokens.map((token) => token.replaceAll("~", "~0").replaceAll("/", "~1")).join("/")}`;
}

export function resolveScopedPath(path: string, scope: PointerTokens): PointerTokens | null {
  if (path.startsWith("/") || path === "") return parsePointer(path);
  const relative = parsePointer(`/${path}`);
  return relative ? [...scope, ...relative] : null;
}

export function getAt(root: JsonValue | undefined, tokens: PointerTokens): JsonValue | undefined {
  let current: JsonValue | undefined = root;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      if (!INDEX.test(token)) return undefined;
      current = current[Number(token)];
    } else if (isJsonObject(current)) {
      current = Object.hasOwn(current, token) ? current[token] : undefined;
    } else {
      return undefined;
    }
  }
  return current;
}

function containerFor(next: string | undefined): JsonValue {
  return next !== undefined && (INDEX.test(next) || next === "-") ? [] : {};
}

function setIn(
  node: JsonValue | undefined,
  tokens: PointerTokens,
  at: number,
  value: JsonValue | null,
): JsonValue | undefined {
  const token = tokens[at];
  if (token === undefined) return value === null ? undefined : value;
  const remove = value === null && at === tokens.length - 1;
  if (Array.isArray(node)) {
    const copy = [...node];
    const index = token === "-" ? copy.length : INDEX.test(token) ? Number(token) : -1;
    if (index < 0) return node;
    if (remove) {
      if (index < copy.length) copy.splice(index, 1);
      return copy;
    }
    if (index > copy.length) return node;
    const child = setIn(copy[index] ?? containerFor(tokens[at + 1]), tokens, at + 1, value);
    if (child === undefined) return copy;
    copy[index] = child;
    return copy;
  }
  const base: JsonObject = isJsonObject(node) ? { ...node } : {};
  if (remove) {
    delete base[token];
    return base;
  }
  const existing = Object.hasOwn(base, token) ? base[token] : undefined;
  const child = setIn(existing ?? containerFor(tokens[at + 1]), tokens, at + 1, value);
  if (child === undefined) delete base[token];
  else base[token] = child;
  return base;
}

export function setAt(
  root: JsonObject,
  tokens: PointerTokens,
  value: JsonValue | null,
): JsonObject {
  if (tokens.length === 0) return isJsonObject(value) ? value : {};
  const next = setIn(root, tokens, 0, value);
  return isJsonObject(next) ? next : root;
}

export function toJson(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === "object") {
    const out: JsonObject = {};
    for (const [key, inner] of Object.entries(value))
      if (inner !== undefined) out[key] = toJson(inner);
    return out;
  }
  return null;
}

export function toJsonObject(value: Readonly<Record<string, unknown>>): JsonObject {
  const json = toJson(value);
  return isJsonObject(json) ? json : {};
}
