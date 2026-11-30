import type { ModelMessage } from "ai";
import { isRecord } from "../../utils/type-guards.ts";
import { findPlaceholderDestinations } from "../../workflows/destination-placeholders.ts";

function hasExample(value: unknown): boolean {
  return (
    typeof value === "string" &&
    findPlaceholderDestinations(value, "all").some((hit) => hit.kind.startsWith("placeholder_"))
  );
}

// Prefer a follow-up question only after the person has submitted a business destination.
// A sample in documentation, an optional example field or an external tool result is not such an answer.
export function exampleDestinationGuidance(
  userText: string | null,
  messages: ModelMessage[],
): "example" | "submitted_destination" | null {
  if (userText !== null) return hasExample(userText) ? "example" : null;
  const latest = messages.at(-1);
  if (latest?.role === "user") return hasExample(latest.content) ? "example" : null;
  if (latest?.role !== "tool") return null;
  const question = messages.at(-2);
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
        if (/sample|example|beispiel/i.test(field.name)) continue;
        if (
          /(?:^|_)(?:recipient|receiver|destination|webhook|empfaenger|empfänger)(?:_|$)/i.test(
            field.name,
          ) &&
          hasExample(values[field.name])
        )
          return "submitted_destination";
      }
    }
    return "example";
  }
  return null;
}
