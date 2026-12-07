import { DESTINATION_FIELD_NAME, EXAMPLE_FIELD_NAME } from "@shared/i18n/authoring-patterns.ts";
import type { ModelMessage } from "ai";
import { isRecord } from "../../utils/index.ts";
import { findPlaceholderDestinations } from "../../workflows/index.ts";

type Guidance = "example" | "submitted_destination" | null;

function hasExample(value: unknown): boolean {
  return (
    typeof value === "string" &&
    findPlaceholderDestinations(value, "all").some((hit) => hit.kind.startsWith("placeholder_"))
  );
}

function formAnswerGuidance(
  latest: ModelMessage | undefined,
  question: ModelMessage | undefined,
): Guidance {
  if (latest?.role !== "tool") return null;
  for (const part of latest.content) {
    if (
      part.type !== "tool-result" ||
      !["ask_user_form", "ask_user_text"].includes(part.toolName) ||
      part.output.type !== "json"
    )
      continue;
    const result = part.output.value;
    if (!isRecord(result) || result.status !== "resolved" || !isRecord(result.response)) continue;
    const response = result.response;
    if (response.declined === true || response.confirmed === false) continue;
    if (!hasExample(JSON.stringify(response))) continue;
    const call =
      question?.role === "assistant" && Array.isArray(question.content)
        ? question.content.find((p) => p.type === "tool-call" && p.toolCallId === part.toolCallId)
        : undefined;
    if (
      call?.type === "tool-call" &&
      isRecord(call.input) &&
      !call.input.commit_intent &&
      Array.isArray(call.input.fields) &&
      isRecord(response.values)
    ) {
      const values = response.values;
      for (const field of call.input.fields) {
        if (
          !isRecord(field) ||
          typeof field.name !== "string" ||
          field.sensitive ||
          field.type !== "text"
        )
          continue;
        if (EXAMPLE_FIELD_NAME.test(field.name)) continue;
        if (DESTINATION_FIELD_NAME.test(field.name) && hasExample(values[field.name]))
          return "submitted_destination";
      }
    }
    return "example";
  }
  return null;
}

function alreadyAskedAgain(messages: ModelMessage[]): boolean {
  for (let i = messages.length - 3; i >= 1; i--) {
    if (formAnswerGuidance(messages[i], messages[i - 1]) === "submitted_destination") return true;
  }
  return false;
}

export function exampleDestinationGuidance(
  userText: string | null,
  messages: ModelMessage[],
): Guidance {
  if (userText !== null) return hasExample(userText) ? "example" : null;
  const latest = messages.at(-1);
  if (latest?.role === "user") return hasExample(latest.content) ? "example" : null;
  const guidance = formAnswerGuidance(latest, messages.at(-2));
  if (guidance === "submitted_destination" && alreadyAskedAgain(messages)) return "example";
  return guidance;
}
