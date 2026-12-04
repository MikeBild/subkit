import { STATUS_WORDS, type StatusState } from "@ui/lib/status-vocabulary";

/**
 * Task-run states in running text, lower case. Every state except `sleeping` takes its word
 * from the shared status vocabulary; `sleeping` keeps its own word because it carries the
 * time of the next check ("sleeping until 14:00").
 */
const VOCABULARY: Record<Exclude<RunStateWord, "sleeping">, StatusState> = {
  running: "running",
  waiting: "you",
  result_ready: "you",
  completed: "done",
  aborted: "stopped",
  failed: "failed",
};

function lower(word: string): string {
  return word.charAt(0).toLowerCase() + word.slice(1);
}

function words(locale: "de" | "en", sleeping: string) {
  return {
    running: lower(STATUS_WORDS[locale][VOCABULARY.running]),
    waiting: lower(STATUS_WORDS[locale][VOCABULARY.waiting]),
    sleeping,
    result_ready: lower(STATUS_WORDS[locale][VOCABULARY.result_ready]),
    completed: lower(STATUS_WORDS[locale][VOCABULARY.completed]),
    aborted: lower(STATUS_WORDS[locale][VOCABULARY.aborted]),
    failed: lower(STATUS_WORDS[locale][VOCABULARY.failed]),
  };
}

export type RunStateWord =
  | "running"
  | "waiting"
  | "sleeping"
  | "result_ready"
  | "completed"
  | "aborted"
  | "failed";

export const RUN_STATE_WORDS_EN: Record<RunStateWord, string> = words("en", "sleeping");

export const RUN_STATE_WORDS_DE: Record<RunStateWord, string> = words("de", "schläft");
