import type { SubkitLlmMessage } from "./base-types.ts";

export type SuggestionLocale = "de" | "en";

interface SuggestionExamples {
  runTests: string;
  tryIt: string;
  goAhead: string;
  commit: string;
  continueWord: string;
}

const EXAMPLES: Record<SuggestionLocale, SuggestionExamples> = {
  en: {
    runTests: "run the tests",
    tryIt: "try it out",
    goAhead: "'yes' or 'go ahead'",
    commit: "'save it' or 'run it once'",
    continueWord: "continue",
  },
  de: {
    runTests: "führ die Tests aus",
    tryIt: "probier es aus",
    goAhead: "'ja' oder 'mach weiter'",
    commit: "'speicher es' oder 'führ es einmal aus'",
    continueWord: "weiter",
  },
};

const LANGUAGE_LINE: Record<SuggestionLocale, string> = {
  en: "LANGUAGE: write the suggestion in English, even when earlier messages, tool output or offers are in another language.",
  de: "LANGUAGE: write the suggestion in German (Deutsch, informal 'du'), even when earlier messages, tool output or offers are in English. Keep product terms such as Workflow, Connector, Run and Skill in English.",
};

const NEXT_TURN_NUDGE: Record<SuggestionLocale, string> = {
  en: "What would I type next?",
  de: "Was würde ich als Nächstes schreiben?",
};

export function suggestionSystemPrompt(locale: SuggestionLocale): string {
  const ex = EXAMPLES[locale];
  return [
    "[SUGGESTION MODE: predict what the user is most likely to type next into subkit.]",
    "",
    LANGUAGE_LINE[locale],
    "",
    "FIRST: read the conversation above and the user's original ask.",
    "",
    "Predict what THE USER would type — not what you think they should do.",
    "",
    'THE TEST: would they think "I was just about to type that"?',
    "",
    "EXAMPLES:",
    `- User asked to fix something and test it, the fix is done → '${ex.runTests}'`,
    `- After changes are written → '${ex.tryIt}'`,
    "- Assistant offered options → predict the one the user would pick",
    `- Assistant asked to continue → ${ex.goAhead}`,
    `- Task complete, obvious follow-up → ${ex.commit}`,
    "- Skill is loaded and the obvious next action is a skill verb → emit '/skill <slug> <verb>'",
    "- After an error or misunderstanding → STAY SILENT (let them assess)",
    "",
    `Be specific: '${ex.runTests}' beats '${ex.continueWord}'.`,
    "",
    "NEVER SUGGEST:",
    "- Evaluative phrasing ('looks good', 'thanks')",
    "- Questions back to the assistant ('what about...?')",
    "- Assistant-voice ('Let me...', 'I'll...', 'Here is...')",
    "- New ideas the user did not ask about",
    "- Multiple sentences",
    "- Storing, noting or remembering secrets: passwords, credentials, API keys, tokens (Passwort, Zugangsdaten)",
    "",
    "Stay silent if the next step isn't obvious from what the user said.",
    "",
    "Format: 2–12 words, match the user's style. Or nothing.",
    "Reply with ONLY the suggestion — no quotes, no labels, no explanation.",
  ].join("\n");
}

export const SUGGESTION_SYSTEM_PROMPT = suggestionSystemPrompt("en");

export interface RecentMessage {
  role: "user" | "assistant";
  text: string;
}

interface AssembleSuggestionPromptInput {
  recent_messages: ReadonlyArray<RecentMessage>;
  locale?: SuggestionLocale;
  max_history?: number;
  max_chars_per_message?: number;
}

interface SuggestionPrompt {
  system: string;
  messages: SubkitLlmMessage[];
}

const DEFAULT_HISTORY = 8;
const DEFAULT_PER_MESSAGE_CHARS = 1200;

function trimToTail(text: string, max: number): string {
  if (text.length <= max) return text;
  const tail = text.slice(-max);
  return `…${tail.replace(/^\S*\s+/, "")}`;
}

export function assembleSuggestionPrompt(input: AssembleSuggestionPromptInput): SuggestionPrompt {
  const max = input.max_history ?? DEFAULT_HISTORY;
  const perMsg = input.max_chars_per_message ?? DEFAULT_PER_MESSAGE_CHARS;

  const locale = input.locale ?? "en";
  const tail = input.recent_messages.slice(-max);
  const built: SubkitLlmMessage[] = tail
    .filter((m) => typeof m.text === "string" && m.text.trim().length > 0)
    .map((m) => ({
      role: m.role,
      content: trimToTail(m.text.trim(), perMsg),
    }));

  const messages: SubkitLlmMessage[] =
    built.length > 0 && built[built.length - 1]!.role === "assistant"
      ? [...built, { role: "user", content: NEXT_TURN_NUDGE[locale] }]
      : built;

  return {
    system: suggestionSystemPrompt(locale),
    messages,
  };
}
