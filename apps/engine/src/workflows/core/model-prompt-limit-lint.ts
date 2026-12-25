import type { StepDef } from "../types.ts";
import type { ValidationError } from "./validator.ts";

export const MODEL_PROMPT_LIMIT_RULE = "model.prompt_missing_schema_limit";

const MAX_SCHEMA_DEPTH = 16;

type Schema = Record<string, unknown>;

interface SchemaLimit {
  path: string;
  keyword: "maxItems" | "maxLength";
  limit: number;
}

function isSchema(value: unknown): value is Schema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bound(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

function ownLimits(schema: Schema, path: string): SchemaLimit[] {
  const label = path || "the answer";
  const maxItems = bound(schema.maxItems);
  const maxLength = bound(schema.maxLength);
  return [
    ...(maxItems !== null ? [{ path: label, keyword: "maxItems" as const, limit: maxItems }] : []),
    ...(maxLength !== null
      ? [{ path: label, keyword: "maxLength" as const, limit: maxLength }]
      : []),
  ];
}

function childSchemas(schema: Schema, path: string): Array<[Schema, string]> {
  const properties = isSchema(schema.properties)
    ? Object.entries(schema.properties).flatMap(
        ([key, value]): Array<[Schema, string]> =>
          isSchema(value) ? [[value, path ? `${path}.${key}` : key]] : [],
      )
    : [];
  const items = Array.isArray(schema.items)
    ? schema.items.flatMap(
        (value, index): Array<[Schema, string]> =>
          isSchema(value) ? [[value, `${path}[${index}]`]] : [],
      )
    : isSchema(schema.items)
      ? [[schema.items, `${path}[]`] as [Schema, string]]
      : [];
  const branches = [schema.anyOf, schema.oneOf, schema.allOf].flatMap((list) =>
    Array.isArray(list)
      ? list.filter(isSchema).map((branch): [Schema, string] => [branch, path])
      : [],
  );
  return [...properties, ...items, ...branches];
}

export function schemaLimits(schema: unknown, path = "", depth = 0): SchemaLimit[] {
  if (!isSchema(schema) || depth > MAX_SCHEMA_DEPTH) return [];
  return [
    ...ownLimits(schema, path),
    ...childSchemas(schema, path).flatMap(([child, childPath]) =>
      schemaLimits(child, childPath, depth + 1),
    ),
  ];
}

function mentions(text: string, limit: number): boolean {
  return new RegExp(`(?<!\\d)${limit}(?!\\d)`).test(text);
}

function describe(limit: SchemaLimit): string {
  const unit = limit.keyword === "maxItems" ? "entries" : "characters";
  return `${limit.path}: at most ${limit.limit} ${unit} (${limit.keyword})`;
}

export function modelPromptLimitWarnings(
  steps: readonly StepDef[],
): Array<ValidationError & { rule_id: string }> {
  return steps.flatMap((step) => {
    if (step.kind !== "model") return [];
    const text = [step.prompt, step.system ?? ""].join("\n");
    const missing = schemaLimits(step.output_schema).filter(
      (limit) => !mentions(text, limit.limit),
    );
    if (missing.length === 0) return [];
    return [
      {
        path: `steps.${step.id}.prompt`,
        rule_id: MODEL_PROMPT_LIMIT_RULE,
        message: `model step ${step.id}: the prompt does not state these output_schema limits: ${missing
          .map(describe)
          .join(
            "; ",
          )}. A model that does not know a limit can exceed it, and the step fails with model_output_invalid. State each limit in the prompt with its number, and for lists say to merge related entries.`,
      },
    ];
  });
}
