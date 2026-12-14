import {
  MODEL_STEP_DEFAULT_OUTPUT_TOKENS,
  MODEL_STEP_MAX_OUTPUT_TOKENS,
  type StepDef,
} from "../types.ts";
import type { ValidationError } from "./validator.ts";

export const MODEL_OUTPUT_LIMIT_RULE = "model.output_limit_below_schema";

const JSON_CHARS_PER_TOKEN = 4;
const WARN_ABOVE_LIMIT_FACTOR = 1.25;
const SUGGESTED_HEADROOM_FACTOR = 1.25;
const SUGGESTION_ROUNDING_TOKENS = 1024;
const MAX_SCHEMA_DEPTH = 16;
const NUMBER_CHARS_WITHOUT_BOUNDS = 12;
const BOOLEAN_CHARS = 5;
const NULL_CHARS = 4;
const STRING_QUOTE_CHARS = 2;
const CONTAINER_BRACKET_CHARS = 2;
const PROPERTY_OVERHEAD_CHARS = 4;

type Schema = Record<string, unknown>;

function isSchema(value: unknown): value is Schema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bound(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

function literalChars(values: readonly unknown[]): number {
  return Math.max(0, ...values.map((value) => JSON.stringify(value)?.length ?? 0));
}

function numberChars(schema: Schema): number {
  const finite = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);
  const upper = [schema.maximum, schema.exclusiveMaximum].find(finite);
  const lower = [schema.minimum, schema.exclusiveMinimum].find(finite);
  if (upper === undefined || lower === undefined) return NUMBER_CHARS_WITHOUT_BOUNDS;
  return Math.max(String(upper).length, String(lower).length);
}

function stringChars(schema: Schema): number {
  return STRING_QUOTE_CHARS + (bound(schema.maxLength) ?? bound(schema.minLength) ?? 0);
}

function arrayChars(schema: Schema, depth: number): number {
  const count = bound(schema.maxItems) ?? bound(schema.minItems) ?? 0;
  const item = isSchema(schema.items) ? schemaChars(schema.items, depth + 1) : 0;
  return CONTAINER_BRACKET_CHARS + count * (item + 1);
}

function objectChars(schema: Schema, depth: number): number {
  const properties = isSchema(schema.properties) ? Object.entries(schema.properties) : [];
  return (
    CONTAINER_BRACKET_CHARS +
    properties.reduce(
      (sum, [key, value]) =>
        sum +
        key.length +
        PROPERTY_OVERHEAD_CHARS +
        (isSchema(value) ? schemaChars(value, depth + 1) : 0),
      0,
    )
  );
}

function typedChars(schema: Schema, type: unknown, depth: number): number {
  switch (type) {
    case "string":
      return stringChars(schema);
    case "number":
    case "integer":
      return numberChars(schema);
    case "boolean":
      return BOOLEAN_CHARS;
    case "null":
      return NULL_CHARS;
    case "array":
      return arrayChars(schema, depth);
    case "object":
      return objectChars(schema, depth);
    default:
      if (isSchema(schema.properties)) return objectChars(schema, depth);
      if (isSchema(schema.items)) return arrayChars(schema, depth);
      return 0;
  }
}

function schemaChars(schema: Schema, depth: number): number {
  if (depth > MAX_SCHEMA_DEPTH) return 0;
  if (Array.isArray(schema.enum)) return literalChars(schema.enum);
  if ("const" in schema) return literalChars([schema.const]);
  const branches = [schema.anyOf, schema.oneOf].flatMap((list) =>
    Array.isArray(list) ? list.filter(isSchema) : [],
  );
  if (branches.length > 0)
    return Math.max(...branches.map((branch) => schemaChars(branch, depth + 1)));
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  return Math.max(0, ...types.map((type) => typedChars(schema, type, depth)));
}

export function modelOutputTokenFloor(outputSchema: unknown): number {
  if (!isSchema(outputSchema)) return 0;
  return Math.ceil(schemaChars(outputSchema, 0) / JSON_CHARS_PER_TOKEN);
}

function suggestedLimit(floor: number): number {
  const padded = Math.ceil(floor * SUGGESTED_HEADROOM_FACTOR);
  const rounded = Math.ceil(padded / SUGGESTION_ROUNDING_TOKENS) * SUGGESTION_ROUNDING_TOKENS;
  return Math.min(MODEL_STEP_MAX_OUTPUT_TOKENS, rounded);
}

function limitMessage(stepId: string, floor: number, limit: number, explicit: boolean): string {
  const current = explicit
    ? `max_output_tokens is ${limit.toLocaleString("en-US")}`
    : `max_output_tokens is not set, so the default of ${limit.toLocaleString("en-US")} applies`;
  const head = `model step ${stepId}: its output_schema allows answers of at least ~${floor.toLocaleString("en-US")} tokens, but ${current}. A long answer is cut off and the step fails with model_output_truncated.`;
  if (floor > MODEL_STEP_MAX_OUTPUT_TOKENS)
    return `${head} Even the maximum of ${MODEL_STEP_MAX_OUTPUT_TOKENS.toLocaleString("en-US")} is too small: lower maxItems or maxLength in output_schema, or split the work across several steps.`;
  return `${head} Set max_output_tokens to about ${suggestedLimit(floor).toLocaleString("en-US")}, or lower maxItems or maxLength in output_schema.`;
}

export function modelOutputLimitWarnings(
  steps: readonly StepDef[],
): Array<ValidationError & { rule_id: string }> {
  return steps.flatMap((step) => {
    if (step.kind !== "model") return [];
    const explicit = typeof step.max_output_tokens === "number";
    const limit = step.max_output_tokens ?? MODEL_STEP_DEFAULT_OUTPUT_TOKENS;
    const floor = modelOutputTokenFloor(step.output_schema);
    if (floor <= limit * WARN_ABOVE_LIMIT_FACTOR) return [];
    return [
      {
        path: `steps.${step.id}.max_output_tokens`,
        rule_id: MODEL_OUTPUT_LIMIT_RULE,
        message: limitMessage(step.id, floor, limit, explicit),
      },
    ];
  });
}
