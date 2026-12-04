export type BubbleSide = "answer" | "subkit" | "system";

export function bubbleSide(role: string): BubbleSide {
  if (role === "user") return "answer";
  if (role === "assistant") return "subkit";
  return "system";
}

export function bubbleContinues(previous: BubbleSide | null, current: BubbleSide): boolean {
  return previous !== null && previous === current && current !== "system";
}

export interface SpokenEntry {
  role: string;
  spoke: boolean;
}

export function previousSides(entries: readonly SpokenEntry[]): (BubbleSide | null)[] {
  return entries.map((_, index) => {
    const entry = index > 0 ? entries[index - 1] : undefined;
    return entry?.spoke ? bubbleSide(entry.role) : null;
  });
}

export type AnswerPhase = "none" | "streaming" | "paused";

/**
 * The answer bubble appears with its first token. Before that, the activity line alone says
 * what is happening; an empty bubble beside it would be a second waiting indicator. While a
 * tool call runs after the first words, the bubble keeps its text without the caret: the
 * activity line shows the step, so only one of them moves. Whether the send is still pending
 * does not matter here: the streamed text exists only while a turn streams.
 */
export function answerPhase(input: { streamedText: string; openCalls: number }): AnswerPhase {
  if (!input.streamedText) return "none";
  return input.openCalls > 0 ? "paused" : "streaming";
}
