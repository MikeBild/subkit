import type { WebSearchStep } from "../types.ts";
import { MODEL_STEP_DATA_PLACEHOLDERS, type ModelStepPlaceholder } from "./model-step-checks.ts";
import { type PlaceholderKind, parsePlaceholders } from "./placeholder-parser.ts";

export const WEB_SEARCH_SECRET_PLACEHOLDER = "web_search_secret_placeholder";

const SECRET_PLACEHOLDER_MESSAGE =
  "A web_search step cannot use credentials, secrets or connector settings: they would be sent to the search provider. Use input, scope, item, state or caller values only.";

export interface WebSearchStepRefusal {
  code: string;
  message: string;
  details: { refused: Array<{ field: string; token: string }> };
}

export const WEB_SEARCH_STEP_OUTPUT_TOKENS = 4096;

export type WebSearchEmptyValue = [] | null;

export type WebSearchSchemaAdmission =
  | { ok: true; empty: WebSearchEmptyValue }
  | {
      ok: false;
      code: "web_search_schema_invalid" | "web_search_schema_rejects_empty";
      message: string;
    };

export interface WebSearchSchemaContract {
  compile(schema: Record<string, unknown>): { ok: true } | { ok: false; error: string };
  accepts(value: unknown, schema: Record<string, unknown>): boolean;
}

export function webSearchEmptyValue(schema: Record<string, unknown>): WebSearchEmptyValue {
  return schema.type === "array" ? [] : null;
}

export function webSearchSchemaAdmission(
  schema: Record<string, unknown>,
  contract: WebSearchSchemaContract,
): WebSearchSchemaAdmission {
  const compiled = contract.compile(schema);
  if (!compiled.ok)
    return {
      ok: false,
      code: "web_search_schema_invalid",
      message: `web_search output_schema is not a valid JSON Schema: ${compiled.error}`,
    };
  const empty = webSearchEmptyValue(schema);
  if (contract.accepts(empty, schema)) return { ok: true, empty };
  const shown = empty === null ? "null" : "[]";
  const hint =
    empty === null
      ? 'Allow null, for example "type": ["object", "null"].'
      : "Remove minItems or other constraints that forbid an empty list.";
  return {
    ok: false,
    code: "web_search_schema_rejects_empty",
    message: `web_search output_schema must admit the empty value ${shown}, which the step returns when the search fails, times out or is rate-limited. ${hint}`,
  };
}

export function webSearchStepPlaceholders(
  step: Pick<WebSearchStep, "query" | "instructions">,
): ModelStepPlaceholder[] {
  const fields: Array<[string, string | undefined]> = [
    ["query", step.query],
    ["instructions", step.instructions],
  ];
  return fields.flatMap(([field, text]) =>
    text === undefined
      ? []
      : parsePlaceholders(text).tokens.map((token) => ({
          field,
          kind: token.kind,
          token: token.raw,
          path: [token.kind, ...(token.stepId ? [token.stepId] : []), ...token.path].join("."),
        })),
  );
}

export function webSearchPlaceholderRefusal(
  placeholders: ReadonlyArray<Pick<ModelStepPlaceholder, "field" | "kind" | "token">>,
): WebSearchStepRefusal | null {
  const refused = placeholders
    .filter((placeholder) => !MODEL_STEP_DATA_PLACEHOLDERS.has(placeholder.kind as PlaceholderKind))
    .map(({ field, token }) => ({ field, token }));
  if (refused.length === 0) return null;
  return {
    code: WEB_SEARCH_SECRET_PLACEHOLDER,
    message: SECRET_PLACEHOLDER_MESSAGE,
    details: { refused },
  };
}

export function webSearchStepValidationErrors(
  step: WebSearchStep,
  contract: WebSearchSchemaContract,
): Array<{ path: string; message: string }> {
  const errors: Array<{ path: string; message: string }> = [];
  const admission = webSearchSchemaAdmission(step.output_schema, contract);
  if (!admission.ok)
    errors.push({ path: `steps.${step.id}.output_schema`, message: admission.message });
  const refusal = webSearchPlaceholderRefusal(webSearchStepPlaceholders(step));
  for (const { field, token } of refusal?.details.refused ?? [])
    errors.push({
      path: `steps.${step.id}.${field}`,
      message: `${token}: ${SECRET_PLACEHOLDER_MESSAGE}`,
    });
  return errors;
}
