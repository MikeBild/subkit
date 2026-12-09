import { FINAL_RUN_PICK_KIND, FINAL_RUN_SAVE_ONLY } from "./i18n/final-run-pick.ts";

export interface OpenQuestion {
  readonly tool_name: string;
  readonly input?: unknown;
}

export type QuestionClass = "typed" | "authority" | "button_only" | "secret";

export type TypedReply =
  | { readonly kind: "answer"; readonly output: Readonly<Record<string, unknown>> }
  | { readonly kind: "message" }
  | { readonly kind: "refused" };

const MESSAGE: TypedReply = { kind: "message" };
const REFUSED: TypedReply = { kind: "refused" };

const LINK_KEYS = ["approval_url", "authorization_url"];

const BUTTON_ONLY_KINDS: ReadonlySet<unknown> = new Set(["support_report"]);

const COMMIT_INTENT_KEY = "commit_intent";

const AUTHORITY_KEYS = [
  COMMIT_INTENT_KEY,
  "approval_handle",
  "effect",
  "target",
  "bound_action",
  "device",
  "diff",
  "diffs",
];

const PLAIN_CONFIRM_KEYS = new Set(["question", "summary", "kind", "default", "playbook_step_id"]);

const YES = new Set([
  "ja",
  "jo",
  "jep",
  "klar",
  "ok",
  "okay",
  "yes",
  "y",
  "yep",
  "yeah",
  "sure",
  "mach",
  "mach das",
  "mach mal",
  "mach los",
  "los",
  "na los",
  "leg los",
  "los geht's",
  "passt",
  "passt so",
  "einverstanden",
  "gerne",
  "go ahead",
  "go for it",
  "sounds good",
  "looks good",
  "lgtm",
  "proceed",
  "erlauben",
  "einmal erlauben",
  "allow",
  "allow once",
  "go",
  "do it",
  "confirm",
  "ship it",
  "speichern",
  "freigeben",
  "freigegeben",
  "genehmigt",
  "save",
  "approve",
]);

const YES_ACTION_WORDS = new Set([
  "bitte",
  "speichern",
  "freigeben",
  "erlauben",
  "ausführen",
  "please",
  "save",
  "approve",
  "allow",
  "run",
]);

const NO = new Set([
  "nein",
  "ne",
  "nee",
  "nö",
  "no",
  "n",
  "nope",
  "ablehnen",
  "abbrechen",
  "stopp",
  "stop",
  "decline",
  "cancel",
  "lieber nicht",
  "wait",
  "hold on",
  "not now",
]);

function normalized(text: string): string {
  return text
    .trim()
    .toLocaleLowerCase("de")
    .replace(/[.!?,;:\s]+$/u, "")
    .replace(/\s+/gu, " ");
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function yesWithAction(text: string): boolean {
  const words = text.replace(/,/gu, " ").split(" ").filter(Boolean);
  const [first, ...rest] = words;
  if (first === undefined || rest.length === 0) return false;
  return (
    (YES.has(first) || YES_ACTION_WORDS.has(first)) &&
    rest.every((word) => YES_ACTION_WORDS.has(word))
  );
}

export type FinalRunReply = "run" | "save";

export function isFinalRunCard(question: OpenQuestion): boolean {
  return (
    question.tool_name === "ask_user_confirm" &&
    record(record(question.input)?.commit_intent)?.kind === "save_workflow_draft"
  );
}

export function isFinalRunPick(question: OpenQuestion): boolean {
  return (
    question.tool_name === "ask_user_choice" && record(question.input)?.kind === FINAL_RUN_PICK_KIND
  );
}

export function finalRunCardReply(question: OpenQuestion, text: string): FinalRunReply | null {
  return isFinalRunCard(question) ? finalRunReply(text) : null;
}

export function finalRunReply(text: string): FinalRunReply | null {
  const said = normalized(text).replace(/,/gu, "").replace(/’/gu, "'");
  if (!said || said.length > 60) return null;
  if (FINAL_RUN_SAVE_ONLY.has(said)) return "save";
  return typedYesNo(text) === true ? "run" : null;
}

export function typedYesNo(text: string): boolean | null {
  const word = normalized(text);
  if (!word || word.length > 40) return null;
  if (YES.has(word)) return true;
  if (NO.has(word)) return false;
  if (yesWithAction(word)) return true;
  return null;
}

const OPTION_NUMBER = /^\d{1,2}$/u;
const OPTION_NUMBERS = /^\d{1,2}(?:\s*[,;]?\s*\d{1,2})*$/u;

function shownOptions(input: unknown): { value: string; label: string | null }[] {
  const options = record(input)?.options;
  if (!Array.isArray(options)) return [];
  return options.flatMap((option) => {
    const entry = record(option);
    if (!entry || typeof entry.value !== "string" || entry.value.length === 0) return [];
    return [{ value: entry.value, label: typeof entry.label === "string" ? entry.label : null }];
  });
}

function numberedValue(options: readonly { value: string }[], typed: string): string | null {
  if (!OPTION_NUMBER.test(typed)) return null;
  return options[Number(typed) - 1]?.value ?? null;
}

function choiceValue(input: unknown, text: string): string | null {
  const options = shownOptions(input);
  if (options.length === 0) return null;
  const typed = normalized(text);
  if (!typed) return null;
  const matched = new Set<string>();
  for (const option of options) {
    const names = [option.value, option.label];
    if (names.some((name) => name !== null && normalized(name) === typed))
      matched.add(option.value);
  }
  const [only] = matched;
  if (matched.size === 1 && only !== undefined) return only;
  return matched.size === 0 ? numberedValue(options, typed) : null;
}

function bound(input: unknown, key: "min" | "max"): number | null {
  const value = record(input)?.[key];
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function multiValues(input: unknown, text: string): string[] | null {
  const options = shownOptions(input);
  const typed = normalized(text);
  if (options.length === 0 || !OPTION_NUMBERS.test(typed)) return null;
  const picked = new Set<number>();
  for (const part of typed.split(/[\s,;]+/u).filter(Boolean)) {
    const index = Number(part) - 1;
    if (!OPTION_NUMBER.test(part) || options[index] === undefined) return null;
    picked.add(index);
  }
  const min = bound(input, "min") ?? 1;
  const max = bound(input, "max");
  if (picked.size < min || (max !== null && picked.size > max)) return null;
  return [...picked].sort((a, b) => a - b).flatMap((index) => options[index]?.value ?? []);
}

function singleFieldName(input: unknown): string | null {
  const fields = record(input)?.fields;
  if (!Array.isArray(fields) || fields.length !== 1) return null;
  const name = record(fields[0])?.name;
  return typeof name === "string" && name.length > 0 ? name : null;
}

function present(input: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.some((key) => input[key] !== undefined && input[key] !== null);
}

function plainConfirmation(input: Record<string, unknown>): boolean {
  const kind = input.kind ?? "generic";
  return (
    kind === "generic" &&
    input.destructive !== true &&
    Object.keys(input).every((key) => PLAIN_CONFIRM_KEYS.has(key))
  );
}

function asksForSecret(input: Record<string, unknown>): boolean {
  const fields = Array.isArray(input.fields) ? input.fields : [];
  return fields.some((field) => {
    const entry = record(field);
    return entry !== null && (entry.type === "password" || entry.sensitive === true);
  });
}

const COMMIT_CARD_TOOLS: ReadonlySet<string> = new Set(["ask_user_choice", "ask_user_form"]);

function defaultChoice(input: unknown): string | null {
  const entry = record(input);
  const options = Array.isArray(entry?.options) ? entry.options : [];
  const values = options.flatMap((option) => {
    const value = record(option)?.value;
    return typeof value === "string" ? [value] : [];
  });
  if (typeof entry?.default === "string" && values.includes(entry.default)) return entry.default;
  return values.length === 1 ? (values[0] ?? null) : null;
}

function defaultForm(input: unknown): Record<string, unknown> | null {
  const fields = record(input)?.fields;
  if (!Array.isArray(fields)) return null;
  const output: Record<string, unknown> = {};
  for (const field of fields) {
    const entry = record(field);
    const name = entry?.name;
    if (!entry || typeof name !== "string") return null;
    if (entry.default !== undefined) output[name] = entry.default;
    else if (entry.required !== false) return null;
  }
  return output;
}

function approvedCommitCard(question: OpenQuestion, text: string): TypedReply {
  if (question.tool_name === "ask_user_choice") {
    const named = choiceValue(question.input, text);
    if (named !== null) return { kind: "answer", output: { value: named } };
    const value = typedYesNo(text) === true ? defaultChoice(question.input) : null;
    return value === null ? MESSAGE : { kind: "answer", output: { value } };
  }
  const values = typedYesNo(text) === true ? defaultForm(question.input) : null;
  return values === null ? MESSAGE : { kind: "answer", output: values };
}

export function questionClass(question: OpenQuestion): QuestionClass {
  const input = record(question.input) ?? {};
  if (question.tool_name === "ask_user_form" && asksForSecret(input)) return "secret";
  if (present(input, LINK_KEYS) || BUTTON_ONLY_KINDS.has(input.kind)) return "button_only";
  const confirm = question.tool_name === "ask_user_confirm";
  if (!confirm && present(input, [COMMIT_INTENT_KEY]) && COMMIT_CARD_TOOLS.has(question.tool_name))
    return "authority";
  if (present(input, AUTHORITY_KEYS)) return confirm ? "authority" : "button_only";
  if (confirm && !plainConfirmation(input)) return "authority";
  return "typed";
}

export function typedReply(question: OpenQuestion, text: string): TypedReply {
  const kind = questionClass(question);
  if (kind === "secret") return REFUSED;
  if (kind === "button_only" || !text.trim()) return MESSAGE;
  if (kind === "authority" && COMMIT_CARD_TOOLS.has(question.tool_name))
    return approvedCommitCard(question, text);
  if (kind === "authority") {
    const confirmed = typedYesNo(text);
    return confirmed === null ? MESSAGE : { kind: "answer", output: { confirmed } };
  }
  switch (question.tool_name) {
    case "ask_user_text":
      return { kind: "answer", output: { text } };
    case "ask_user_confirm": {
      const confirmed = typedYesNo(text);
      return confirmed === null ? MESSAGE : { kind: "answer", output: { confirmed } };
    }
    case "ask_user_choice": {
      const value = choiceValue(question.input, text);
      return value === null ? MESSAGE : { kind: "answer", output: { value } };
    }
    case "ask_user_multi": {
      const values = multiValues(question.input, text);
      return values === null ? MESSAGE : { kind: "answer", output: { values } };
    }
    case "ask_user_form": {
      const name = singleFieldName(question.input);
      return name === null ? MESSAGE : { kind: "answer", output: { [name]: text } };
    }
    default:
      return MESSAGE;
  }
}
