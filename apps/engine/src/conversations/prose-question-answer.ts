import type { conversationElicitations } from "../db/schema/index.ts";

type Elicitation = typeof conversationElicitations.$inferSelect;

export function isProseQuestionElicitation(
  row: Pick<Elicitation, "tool_call_id" | "tool_name" | "input">,
): boolean {
  const input = row.input as { metadata?: { source?: unknown } } | null;
  return (
    row.tool_call_id === null &&
    row.tool_name === "ask_user_text" &&
    input?.metadata?.source === "loop.prose_question_parked"
  );
}

export function proseQuestionAnswer(row: Elicitation): string | null {
  return isProseQuestionElicitation(row) ? resolvedTextAnswer(row) : null;
}

export function resolvedTextAnswer(
  row: Pick<Elicitation, "tool_name" | "status" | "output">,
): string | null {
  if (row.tool_name !== "ask_user_text" || row.status !== "resolved") return null;
  const output = row.output as { value?: unknown; text?: unknown } | null;
  if (typeof output?.value === "string") return output.value;
  return typeof output?.text === "string" ? output.text : null;
}

export function resolvedChoiceAnswer(
  row: Pick<Elicitation, "tool_name" | "status" | "input" | "output">,
): string | null {
  if (row.tool_name !== "ask_user_choice" || row.status !== "resolved") return null;
  const output = row.output as { value?: unknown } | null;
  const input = row.input as { options?: unknown } | null;
  if (typeof output?.value !== "string" || !Array.isArray(input?.options)) return null;
  const option = input.options.find((item) => item?.value === output.value);
  return typeof option?.label === "string" ? option.label : null;
}

function multiOptionLabel(options: ReadonlyArray<unknown>, value: string): string {
  for (const option of options) {
    if (option === value) return value;
    if (
      option &&
      typeof option === "object" &&
      (option as { value?: unknown }).value === value &&
      typeof (option as { label?: unknown }).label === "string"
    ) {
      return (option as { label: string }).label;
    }
  }
  return value;
}

export function resolvedMultiAnswer(
  row: Pick<Elicitation, "tool_name" | "status" | "input" | "output">,
): string | null {
  if (row.tool_name !== "ask_user_multi" || row.status !== "resolved") return null;
  const output = row.output as { values?: unknown } | null;
  const input = row.input as { options?: unknown } | null;
  if (!Array.isArray(output?.values)) return null;
  const options: ReadonlyArray<unknown> = Array.isArray(input?.options) ? input.options : [];
  const labels = output.values
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .map((value) => multiOptionLabel(options, value));
  return labels.length > 0 ? labels.join(", ") : null;
}
