import { DESTINATION_QUESTION_WORDS } from "@shared/i18n/authoring-patterns.ts";
import { requestRequiresPreparationHold } from "../../execution/index.ts";
import { jsonataInputNames, synthesizeInputSchema } from "../../workflows/index.ts";
import type { StepDef } from "../../workflows/types.ts";
import { isRunnableStep } from "../core/dry-run.ts";

interface PreviewedDefinition {
  steps: readonly unknown[];
  input_schema?: unknown;
  output_transform?: string | undefined;
  validation_expression?: string | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function mentionsDestination(text: unknown): boolean {
  return typeof text === "string" && DESTINATION_QUESTION_WORDS.test(text.replace(/[_-]+/g, " "));
}

export function suppliedPreviewInput(input: unknown, name: string): boolean {
  return isRecord(input) && input[name] !== undefined && input[name] !== null && input[name] !== "";
}

export function hasInputDefault(schema: unknown, name: string): boolean {
  if (!isRecord(schema) || !isRecord(schema.properties) || !isRecord(schema.properties[name]))
    return false;
  return schema.properties[name].default !== undefined;
}

function inputNamesForLiveStep(step: StepDef): string[] {
  const schema = synthesizeInputSchema({
    name: "preview-input-analysis",
    steps: [step],
  } as Parameters<typeof synthesizeInputSchema>[0]);
  return Object.keys(schema?.properties ?? {});
}

export function inputsReadByPreview(definition: PreviewedDefinition): Set<string> {
  return new Set([
    ...(definition.output_transform ? jsonataInputNames(definition.output_transform) : []),
    ...(definition.validation_expression
      ? jsonataInputNames(definition.validation_expression)
      : []),
    ...definition.steps
      .filter(isRunnableStep)
      .filter((step) => step.kind !== "request" || !requestRequiresPreparationHold(step))
      .flatMap(inputNamesForLiveStep),
  ]);
}

export function destinationsBlockingPreview(
  definition: PreviewedDefinition | null | undefined,
  input: unknown,
): string[] {
  const schema = definition?.input_schema;
  if (!definition || !isRecord(schema) || !Array.isArray(schema.required)) return [];
  const read = inputsReadByPreview(definition);
  return schema.required.filter(
    (name): name is string =>
      typeof name === "string" &&
      mentionsDestination(name) &&
      read.has(name) &&
      !hasInputDefault(schema, name) &&
      !suppliedPreviewInput(input, name),
  );
}
