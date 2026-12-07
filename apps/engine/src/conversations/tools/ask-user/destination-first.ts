import { findPlaceholderDestinations } from "../../../workflows/index.ts";
import { creationKind } from "../../loop/creation-request.ts";
import { DESTINATION_QUESTION_REFUSED } from "../../loop/stop-conditions.ts";
import type { ToolResult } from "../index.ts";

const DESTINATION_WORDS =
  /\b(?:recipients?|receivers?|destinations?|webhooks?|channels?|e-?mails?|mail address(?:es)?|email address(?:es)?|addresses|address|to whom|empf(?:ä|ae)nger\w*|e-mail-adressen?|mailadressen?|adressen?|kan(?:al|äle)|an wen)\b/i;

const MESSAGE =
  "Build and preview first; ask for the recipient on the result. Model the missing destination as a workflow input without a default (for example `recipient`, referenced as ${input.recipient} in the write step), fill every other input with a stated default, call author_workflow and dry_run_workflow (the write is held and the recipient is marked missing), show the real output, then ask for the recipient with one ask_user_form on that result. Never fill it with a placeholder.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function mentionsDestination(text: unknown): boolean {
  return typeof text === "string" && DESTINATION_WORDS.test(text.replace(/[_-]+/g, " "));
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
}): ToolResult | null {
  const { userMessage } = params;
  if (params.previewed || !userMessage) return null;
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
