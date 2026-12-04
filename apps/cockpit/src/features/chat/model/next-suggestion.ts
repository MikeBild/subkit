import { containsIdentifier } from "@/lib/presentation";

const MAX_SUGGESTION_CHARS = 200;

export function nextSuggestionOf(event: { type: string; [key: string]: unknown }): string | null {
  if (event.type !== "next_suggestion" || typeof event.suggestion !== "string") return null;
  const text = event.suggestion.replace(/\s+/g, " ").trim();
  return text && text.length <= MAX_SUGGESTION_CHARS ? text : null;
}

export function showsSuggestion(input: {
  suggestion: string | null;
  busy: boolean;
  openQuestion: boolean;
  playbookNextAction?: boolean;
  dismissed?: boolean;
}): input is { suggestion: string; busy: false; openQuestion: false } {
  return (
    Boolean(input.suggestion) &&
    !containsIdentifier(input.suggestion ?? "") &&
    !input.busy &&
    !input.openQuestion &&
    !input.playbookNextAction &&
    !input.dismissed
  );
}
