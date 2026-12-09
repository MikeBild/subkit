import {
  getAt,
  isJsonObject,
  type JsonObject,
  type JsonValue,
  type PointerTokens,
  resolveScopedPath,
} from "./json-pointer.ts";
import { checkDialect } from "./regex-dialect.ts";

export type ValidationResult = {
  readonly valid: boolean;
  readonly code?: string;
  readonly message?: string;
  readonly severity?: "error" | "warning" | "info";
};

export interface EvalContext {
  readonly dataModel: JsonObject;
  readonly scope: PointerTokens;
  readonly index?: number | undefined;
  readonly locale: string;
  readonly timeZone?: string | undefined;
  readonly userActivation?: boolean;
  readonly openUrl?: (url: string) => void;
}

export interface EvalError {
  readonly code: "EXPRESSION_ERROR" | "EXECUTION_ERROR" | "INVALID_FUNCTION_CALL";
  readonly message: string;
}

export type Evaluated =
  | { readonly ok: true; readonly value: JsonValue | undefined }
  | { readonly ok: false; readonly error: EvalError };

class EvaluationFailure extends Error {
  constructor(readonly detail: EvalError) {
    super(detail.message);
  }
}

const SINGLE_AT = /^@([^@]|$)/;
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const MAX_VALUE = 4096;
const MAX_DEPTH = 32;

const fail = (code: EvalError["code"], message: string): never => {
  throw new EvaluationFailure({ code, message });
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function isValidationResult(value: unknown): value is ValidationResult {
  return isRecord(value) && typeof value.valid === "boolean";
}

export function toBoolean(value: JsonValue | undefined): boolean {
  if (typeof value === "boolean") return value;
  if (isValidationResult(value)) return value.valid;
  if (typeof value === "string") return value.toLowerCase() === "true";
  if (typeof value === "number") return value !== 0;
  return false;
}

export function toDisplayString(value: JsonValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

const toNumber = (value: JsonValue | undefined): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)))
    return Number(value);
  return null;
};

const validation = (valid: boolean, code?: string): ValidationResult =>
  valid ? { valid } : code ? { valid, code } : { valid };

type Args = Readonly<Record<string, JsonValue | undefined>>;
type Impl = (args: Args, ctx: EvalContext) => JsonValue | undefined;

function readPath(path: string, ctx: EvalContext): JsonValue | undefined {
  const tokens = resolveScopedPath(path, ctx.scope);
  if (!tokens) return fail("EXPRESSION_ERROR", `invalid path ${path}`);
  return getAt(ctx.dataModel, tokens);
}

function formatDate(value: JsonValue | undefined, pattern: string, ctx: EvalContext): string {
  const date =
    typeof value === "number"
      ? new Date(value)
      : typeof value === "string"
        ? new Date(value)
        : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  const parts = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(ctx.locale, { ...options, timeZone: ctx.timeZone }).format(date);
  const num = (options: Intl.DateTimeFormatOptions, pad: number) =>
    Number(
      new Intl.DateTimeFormat("en-US", { ...options, hourCycle: "h23", timeZone: ctx.timeZone })
        .formatToParts(date)
        .find((part) => part.type !== "literal")?.value ?? "0",
    )
      .toString()
      .padStart(pad, "0");
  const hour24 = Number(num({ hour: "numeric" }, 1)) % 24;
  const tokens: Record<string, () => string> = {
    yyyy: () => num({ year: "numeric" }, 4),
    yy: () => num({ year: "numeric" }, 4).slice(-2),
    MMMM: () => parts({ month: "long" }),
    MMM: () => parts({ month: "short" }),
    MM: () => num({ month: "numeric" }, 2),
    M: () => num({ month: "numeric" }, 1),
    dd: () => num({ day: "numeric" }, 2),
    d: () => num({ day: "numeric" }, 1),
    EEEE: () => parts({ weekday: "long" }),
    E: () => parts({ weekday: "short" }),
    HH: () => String(hour24).padStart(2, "0"),
    H: () => String(hour24),
    hh: () => String(hour24 % 12 || 12).padStart(2, "0"),
    h: () => String(hour24 % 12 || 12),
    mm: () => num({ minute: "numeric" }, 2),
    ss: () => num({ second: "numeric" }, 2),
    a: () => (hour24 < 12 ? "AM" : "PM"),
  };
  return pattern.replace(/yyyy|yy|MMMM|MMM|MM|M|dd|d|EEEE|E|HH|H|hh|h|mm|ss|a|'[^']*'/g, (token) =>
    token.startsWith("'") ? token.slice(1, -1) : (tokens[token]?.() ?? token),
  );
}

const numberFormat = (args: Args, ctx: EvalContext, extra: Intl.NumberFormatOptions) => {
  const value = toNumber(args.value);
  if (value === null) return "";
  const decimals = toNumber(args.decimals);
  return new Intl.NumberFormat(ctx.locale, {
    ...extra,
    useGrouping: args.grouping === undefined ? true : toBoolean(args.grouping),
    ...(decimals === null
      ? {}
      : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
  }).format(value);
};

export const FUNCTIONS: Readonly<Record<string, Impl>> = {
  required: ({ value }) =>
    validation(
      !(
        value === null ||
        value === undefined ||
        value === "" ||
        (Array.isArray(value) && value.length === 0) ||
        (isJsonObject(value) && Object.keys(value).length === 0)
      ),
    ),
  regex: ({ value, pattern }) => {
    if (typeof pattern !== "string") return fail("EXPRESSION_ERROR", "regex needs a pattern");
    const dialect = checkDialect(pattern);
    if (!dialect.ok) return fail("EXPRESSION_ERROR", dialect.reason);
    const text = toDisplayString(value);
    if (Array.from(text).length > MAX_VALUE) return validation(false);
    return validation(dialect.regex.test(text));
  },
  length: ({ value, min, max }) => {
    const size = Array.from(toDisplayString(value)).length;
    const low = toNumber(min);
    const high = toNumber(max);
    return validation((low === null || size >= low) && (high === null || size <= high));
  },
  numeric: ({ value, min, max }) => {
    const n = toNumber(value);
    const low = toNumber(min);
    const high = toNumber(max);
    return validation(n !== null && (low === null || n >= low) && (high === null || n <= high));
  },
  email: ({ value }) => validation(EMAIL.test(toDisplayString(value))),
  formatString: ({ value }, ctx) => interpolate(toDisplayString(value), ctx, 0),
  formatNumber: (args, ctx) => numberFormat(args, ctx, {}),
  formatCurrency: (args, ctx) =>
    typeof args.currency === "string"
      ? numberFormat(args, ctx, { style: "currency", currency: args.currency })
      : "",
  formatDate: ({ value, format }, ctx) => formatDate(value, toDisplayString(format), ctx),
  pluralize: (args, ctx) => {
    const n = toNumber(args.value) ?? 0;
    const category =
      n === 0 && args.zero !== undefined ? "zero" : new Intl.PluralRules(ctx.locale).select(n);
    return toDisplayString(args[category] ?? args.other);
  },
  openUrl: ({ url }, ctx) => {
    if (!ctx.userActivation) return fail("EXPRESSION_ERROR", "openUrl needs a user gesture");
    const target = toDisplayString(url);
    if (!/^https?:\/\//.test(target)) return fail("EXECUTION_ERROR", "only http(s) URLs open");
    ctx.openUrl?.(target);
    return undefined;
  },
  and: ({ values }) => Array.isArray(values) && values.every((v) => toBoolean(v)),
  or: ({ values }) => Array.isArray(values) && values.some((v) => toBoolean(v)),
  not: ({ value }) => !toBoolean(value),
  "@index": ({ offset }, ctx) => {
    if (ctx.index === undefined) return fail("EXECUTION_ERROR", "@index outside a template");
    return ctx.index + (toNumber(offset) ?? 0);
  },
};

function callFunction(
  name: string,
  rawArgs: unknown,
  ctx: EvalContext,
  depth: number,
): JsonValue | undefined {
  const impl = FUNCTIONS[name];
  if (!impl) return fail("INVALID_FUNCTION_CALL", `unknown function ${name}`);
  const args: Record<string, JsonValue | undefined> = {};
  if (isRecord(rawArgs)) {
    for (const [key, value] of Object.entries(rawArgs))
      args[key] = evaluateIn(value, ctx, depth + 1);
  }
  return impl(args, ctx);
}

function evaluateIn(value: unknown, ctx: EvalContext, depth: number): JsonValue | undefined {
  if (depth > MAX_DEPTH) return fail("EXECUTION_ERROR", "expression too deep");
  if (value === undefined) return undefined;
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  )
    return value;
  if (Array.isArray(value)) return value.map((item) => evaluateIn(item, ctx, depth + 1) ?? null);
  if (!isRecord(value)) return undefined;
  const record = value;
  if (typeof record["@path"] === "string") return readPath(record["@path"], ctx);
  if (typeof record["@call"] === "string")
    return callFunction(record["@call"], record.args, ctx, depth);
  const out: JsonObject = {};
  for (const [key, inner] of Object.entries(record)) {
    if (SINGLE_AT.test(key)) return fail("EXPRESSION_ERROR", `reserved key ${key}`);
    const resolved = evaluateIn(inner, ctx, depth + 1);
    if (resolved !== undefined) out[key.startsWith("@@") ? key.slice(1) : key] = resolved;
  }
  return out;
}

function closing(text: string, from: number): number {
  let depth = 1;
  for (let i = from; i < text.length; i += 1) {
    if (text.startsWith("${", i)) {
      depth += 1;
      i += 1;
    } else if (text[i] === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return fail("EXPRESSION_ERROR", "unclosed ${");
}

function splitArgs(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "{" || ch === "(") depth += 1;
    else if (ch === "}" || ch === ")") depth -= 1;
    else if (ch === "," && depth === 0) {
      out.push(body.slice(start, i));
      start = i + 1;
    }
  }
  if (body.slice(start).trim() !== "") out.push(body.slice(start));
  return out;
}

function literal(raw: string, ctx: EvalContext, depth: number): JsonValue | undefined {
  const text = raw.trim();
  if (/^'.*'$|^".*"$/s.test(text)) return text.slice(1, -1);
  if (text === "true" || text === "false") return text === "true";
  if (text.startsWith("${") && text.endsWith("}"))
    return expression(text.slice(2, -1), ctx, depth + 1);
  const n = Number(text);
  if (text !== "" && Number.isFinite(n)) return n;
  return fail("EXPRESSION_ERROR", `bad argument ${text}`);
}

function expression(source: string, ctx: EvalContext, depth: number): JsonValue | undefined {
  if (depth > MAX_DEPTH) return fail("EXECUTION_ERROR", "expression too deep");
  const expr = source.trim();
  const call = /^(@?[\p{L}_][\p{L}\p{N}_]*)\((.*)\)$/su.exec(expr);
  if (!call) return readPath(expr, ctx);
  const [, name = "", body = ""] = call;
  const args: Record<string, JsonValue | undefined> = {};
  for (const part of splitArgs(body)) {
    const colon = part.indexOf(":");
    if (colon < 0) return fail("EXPRESSION_ERROR", `argument needs a name: ${part}`);
    args[part.slice(0, colon).trim()] = literal(part.slice(colon + 1), ctx, depth);
  }
  const impl = FUNCTIONS[name];
  if (!impl) return fail("INVALID_FUNCTION_CALL", `unknown function ${name}`);
  return impl(args, ctx);
}

function interpolate(text: string, ctx: EvalContext, depth: number): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text.startsWith("\\${", i)) {
      out += "${";
      i += 3;
    } else if (text.startsWith("${", i)) {
      const end = closing(text, i + 2);
      out += toDisplayString(expression(text.slice(i + 2, end), ctx, depth + 1));
      i = end + 1;
    } else {
      out += text[i];
      i += 1;
    }
  }
  return out;
}

export function evaluate(value: unknown, ctx: EvalContext): Evaluated {
  try {
    return { ok: true, value: evaluateIn(value, ctx, 0) };
  } catch (error) {
    if (error instanceof EvaluationFailure) return { ok: false, error: error.detail };
    return { ok: false, error: { code: "EXECUTION_ERROR", message: "evaluation failed" } };
  }
}

export function evaluateCheck(
  condition: unknown,
  message: string | undefined,
  ctx: EvalContext,
): ValidationResult {
  const result = evaluate(condition, ctx);
  if (!result.ok)
    return { valid: false, code: result.error.code, message: message ?? result.error.message };
  const value = result.value;
  if (isValidationResult(value)) {
    if (value.valid) return { valid: true };
    const out: ValidationResult = { ...value, severity: value.severity ?? "error" };
    return value.message === undefined && message !== undefined ? { ...out, message } : out;
  }
  if (toBoolean(value)) return { valid: true };
  return message === undefined
    ? { valid: false, severity: "error" }
    : { valid: false, message, severity: "error" };
}
