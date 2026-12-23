import { wrapUntrusted } from "@shared/untrusted-content.ts";
import {
  checkJsonSchemaContract,
  type JsonSchemaViolationDetail,
  jsonSchemaViolationDetails,
  jsonSchemaViolationFacts,
} from "../json-schema-contract.ts";
import {
  isSchemaSegment,
  MAX_MODEL_SCHEMA_VIOLATIONS,
  type ModelSchemaViolation,
} from "./sensitive-diagnostics.ts";

export const MODEL_OUTPUT_INVALID = "model_output_invalid";
export const MODEL_OUTPUT_SCHEMA_INVALID = "model_output_schema_invalid";
export const MODEL_OUTPUT_TRUNCATED = "model_output_truncated";
export const MODEL_PROVIDER_ERROR = "model_provider_error";
export const MODEL_DECLINED = "model_declined";

const CHARS_PER_TOKEN = 4;
const MAX_REPORTED_VIOLATIONS = 20;

export interface ModelStepFailure {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type ModelStepOutcome =
  | { ok: true; output: unknown }
  | { ok: false; failure: ModelStepFailure };

function unescapeDoubleDollar(text: string): string {
  return text.replaceAll("$${", "${");
}

function framed(value: unknown): string {
  return wrapUntrusted(
    "workflow",
    typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? "null"),
  );
}

export interface ModelStepFrameToken {
  raw: string;
  span: { start: number; end: number };
}

export function modelStepFrameText(
  template: string,
  tokens: ReadonlyArray<ModelStepFrameToken>,
  values: ReadonlyMap<string, unknown>,
): string {
  let out = "";
  let cursor = 0;
  for (const token of tokens) {
    out += unescapeDoubleDollar(template.slice(cursor, token.span.start));
    out += values.has(token.raw) ? framed(values.get(token.raw)) : token.raw;
    cursor = token.span.end;
  }
  return out + unescapeDoubleDollar(template.slice(cursor));
}

export function modelStepUserText(prompt: string, input: unknown): string {
  if (input === undefined) return prompt;
  return [prompt, "Input data:", framed(input)].join("\n\n");
}

export function modelStepTokenEstimate(
  texts: ReadonlyArray<string | undefined>,
  maxOutputTokens: number,
): number {
  const chars = texts.reduce((sum, text) => sum + (text?.length ?? 0), 0);
  return Math.ceil(chars / CHARS_PER_TOKEN) + maxOutputTokens;
}

export function modelStepOutcome(
  answer: { object?: unknown; text: string },
  outputSchema: Record<string, unknown>,
): ModelStepOutcome {
  const value = answer.object ?? null;
  if (value === null) {
    return {
      ok: false,
      failure: {
        code: MODEL_OUTPUT_INVALID,
        message:
          "The model did not answer with a JSON value that matches the step's output_schema.",
        details: { text_excerpt: answer.text.slice(0, 500) },
      },
    };
  }
  const check = checkJsonSchemaContract(value, outputSchema, "output_schema");
  if (!check.ok) {
    return {
      ok: false,
      failure: {
        code: MODEL_OUTPUT_SCHEMA_INVALID,
        message: `The step's output_schema is not a usable JSON Schema: ${check.schema_error}`,
      },
    };
  }
  if (check.valid) return { ok: true, output: value };
  const schemaViolations = modelSchemaViolations(value, outputSchema);
  return {
    ok: false,
    failure: {
      code: MODEL_OUTPUT_INVALID,
      message: "The model's answer does not match the step's output_schema.",
      details: {
        violations: check.violations.slice(0, MAX_REPORTED_VIOLATIONS),
        ...(schemaViolations.length > 0 ? { schema_violations: schemaViolations } : {}),
      },
    },
  };
}

function schemaNode(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function declaredChild(
  node: Record<string, unknown> | null,
  segment: string,
): { node: Record<string, unknown> | null } | null {
  const properties = schemaNode(node?.properties);
  if (properties && Object.hasOwn(properties, segment) && isSchemaSegment(segment))
    return { node: schemaNode(properties[segment]) };
  if (/^\d{1,6}$/.test(segment) && node && "items" in node) {
    const items = node.items;
    return {
      node: Array.isArray(items) ? schemaNode(items[Number(segment)]) : schemaNode(items),
    };
  }
  return null;
}

export function schemaDeclaredPath(pointer: string, schema: Record<string, unknown>): string {
  if (pointer === "") return "";
  const safe: string[] = [];
  let node: Record<string, unknown> | null = schema;
  for (const raw of pointer.slice(1).split("/")) {
    const segment = raw.replaceAll("~1", "/").replaceAll("~0", "~");
    const child = declaredChild(node, segment);
    if (!child) {
      safe.push("*");
      break;
    }
    safe.push(segment);
    node = child.node;
  }
  return `/${safe.join("/")}`;
}

export function modelSchemaViolations(
  value: unknown,
  schema: Record<string, unknown>,
): ModelSchemaViolation[] {
  const seen = new Set<string>();
  const out: ModelSchemaViolation[] = [];
  for (const fact of jsonSchemaViolationFacts(value, schema)) {
    const violation = { path: schemaDeclaredPath(fact.pointer, schema), keyword: fact.keyword };
    const key = `${violation.path} ${violation.keyword}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(violation);
    if (out.length >= MAX_MODEL_SCHEMA_VIOLATIONS) break;
  }
  return out;
}

function pointerLabel(pointer: string): string {
  if (pointer === "") return "The answer";
  return pointer
    .slice(1)
    .split("/")
    .map((raw) => raw.replaceAll("~1", "/").replaceAll("~0", "~"))
    .reduce(
      (label, segment) =>
        /^\d+$/.test(segment) ? `${label}[${segment}]` : label ? `${label}.${segment}` : segment,
      "",
    );
}

function valueAt(value: unknown, pointer: string): unknown {
  if (pointer === "") return value;
  return pointer
    .slice(1)
    .split("/")
    .map((raw) => raw.replaceAll("~1", "/").replaceAll("~0", "~"))
    .reduce<unknown>(
      (node, segment) =>
        node && typeof node === "object" ? (node as Record<string, unknown>)[segment] : undefined,
      value,
    );
}

function sizeOf(value: unknown): number | null {
  if (Array.isArray(value)) return value.length;
  if (typeof value === "string") return [...value].length;
  return null;
}

function correctionSentence(value: unknown, violation: JsonSchemaViolationDetail): string {
  const label = pointerLabel(violation.pointer);
  const limit = violation.params.limit;
  const size = sizeOf(valueAt(value, violation.pointer));
  switch (violation.keyword) {
    case "maxItems":
      return `${label} has ${size} entries, at most ${limit} are allowed; merge related entries.`;
    case "minItems":
      return `${label} has ${size} entries, at least ${limit} are required.`;
    case "maxLength":
      return `${label} has ${size} characters, at most ${limit} are allowed; shorten it.`;
    case "minLength":
      return `${label} has ${size} characters, at least ${limit} are required.`;
    case "required":
      return `${label} is missing; it is required.`;
    case "additionalProperties":
      return `${label} has the property "${String(violation.params.additionalProperty)}", which is not allowed; remove it.`;
    default:
      return `${label}: ${violation.message}.`;
  }
}

export function modelStepCorrection(
  answer: { object?: unknown; text: string },
  outputSchema: Record<string, unknown>,
): string | null {
  const value = answer.object ?? null;
  if (value === null) return null;
  const check = checkJsonSchemaContract(value, outputSchema, "output_schema");
  if (!check.ok || check.valid) return null;
  const sentences = [
    ...new Set(
      jsonSchemaViolationDetails(value, outputSchema).map((violation) =>
        correctionSentence(value, violation),
      ),
    ),
  ].slice(0, MAX_REPORTED_VIOLATIONS);
  return [
    "Your previous answer does not match the required JSON schema:",
    ...sentences.map((sentence) => `- ${sentence}`),
    "Answer again with the complete JSON value, corrected so that it meets every limit of the schema.",
  ].join("\n");
}

export function modelStepFirstAttempt(failure: ModelStepFailure): Record<string, unknown> {
  const violations = failure.details?.schema_violations;
  return {
    code: failure.code,
    ...(Array.isArray(violations) ? { schema_violations: violations } : {}),
  };
}
