import { DESTINATION_QUESTION_WORDS } from "@shared/i18n/authoring-patterns.ts";
import { requestRequiresPreparationHold } from "../../../execution/index.ts";
import {
  findPlaceholderDestinations,
  jsonataInputNames,
  synthesizeInputSchema,
} from "../../../workflows/index.ts";
import { isRunnableStep } from "../../core/dry-run.ts";
import { creationKind } from "../../loop/creation-request.ts";
import {
  DESTINATION_QUESTION_REFUSED,
  RECOMMENDED_OPTION_APPLIED,
} from "../../loop/stop-conditions.ts";
import type { ToolResult } from "../index.ts";

const MESSAGE =
  "Build and preview first; ask for the recipient on the result. Model the missing destination as a workflow input without a default (for example `recipient`, referenced as ${input.recipient} in the write step), fill every other input with a stated default, call author_workflow and dry_run_workflow (the write is held and the recipient is marked missing), show the real output, then ask for the recipient with one ask_user_form on that result. Exception: when a step before the write reads the destination (for example a transform that builds the mail), the preview cannot run without it, so build the draft and ask for it once before dry_run_workflow. Never fill it with a placeholder.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

interface PreviewedDefinition {
  steps: readonly unknown[];
  input_schema?: unknown;
  output_transform?: string | undefined;
  validation_expression?: string | undefined;
}

function mentionsDestination(text: unknown): boolean {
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

function inputNamesForLiveStep(step: unknown): string[] {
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

function destinationField(field: unknown): boolean {
  if (!isRecord(field)) return false;
  if (field.type === "password" || field.sensitive === true) return false;
  return mentionsDestination(field.name) || mentionsDestination(field.label);
}

function asksOnlyForDestination(tool: string, input: unknown): boolean {
  if (!isRecord(input)) return false;
  if (tool === "ask_user_text") return mentionsDestination(input.question);
  if (tool !== "ask_user_form" || input.commit_intent !== undefined) return false;
  const fields = Array.isArray(input.fields) ? input.fields : [];
  return fields.length > 0 && fields.every(destinationField);
}

function namesExampleDestination(text: string): boolean {
  return findPlaceholderDestinations(text, "all").some((hit) =>
    hit.kind.startsWith("placeholder_"),
  );
}

export function destinationQuestionBeforePreview(params: {
  tool: string;
  input: unknown;
  userMessage: string | null | undefined;
  previewed: boolean;
  previewBlocked?: boolean;
}): ToolResult | null {
  const { userMessage } = params;
  if (params.previewed || params.previewBlocked || !userMessage) return null;
  const kind = creationKind(userMessage);
  if (kind !== "workflow" && kind !== "agent") return null;
  if (namesExampleDestination(userMessage)) return null;
  if (!asksOnlyForDestination(params.tool, params.input)) return null;
  return {
    ok: false,
    error_code: DESTINATION_QUESTION_REFUSED,
    message: MESSAGE,
    next_best_actions: ["author_workflow", "dry_run_workflow"],
  };
}

export function recommendedOptionDuringCreation(params: {
  input: { default?: string | undefined; options: ReadonlyArray<{ value: string; label: string }> };
  userMessage: string | null | undefined;
  previewed: boolean;
}): ToolResult | null {
  const { input, userMessage } = params;
  if (params.previewed || !userMessage || input.default === undefined) return null;
  if (creationKind(userMessage) === null) return null;
  const option = input.options.find((entry) => entry.value === input.default);
  if (!option) return null;
  return {
    ok: false,
    error_code: RECOMMENDED_OPTION_APPLIED,
    message: `Not asked: this creation runs on stated defaults, so the recommended option "${option.label}" (value ${option.value}) applies. Continue building and previewing with it now, and name it as an assumption on the result so the person can change it there.`,
    next_best_actions: ["author_workflow", "dry_run_workflow"],
  };
}
