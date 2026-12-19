import { findSecretSpans } from "@shared/redaction.ts";

type FilterReason =
  | "empty"
  | "done"
  | "meta_text"
  | "meta_wrapped"
  | "error_message"
  | "prefixed_label"
  | "too_few_words"
  | "too_many_words"
  | "too_long"
  | "multiple_sentences"
  | "has_formatting"
  | "has_identifier"
  | "evaluative"
  | "claude_voice"
  | "repeats_answer"
  | "unknown_catalog"
  | "secret_storage";

const SECRET_TERM_RE =
  /passw(?:ort|ord)|kennw(?:ort|\u00f6rter)|passphrase|passcode|zugangsdaten|anmeldedaten|login[\s-]?daten|credential|api[\s_-]?(?:key|schl\u00fcssel)|access[\s_-]?key|private[\s_-]?key|secret|geheimnis|\btoken\b|(?:access|api|bearer|refresh|auth|personal)[\s_-]?tokens?/i;

const STORE_VERB_RE =
  /\b(?:notier\w*|speicher\w*|abspeicher\w*|merk\w*|vermerk\w*|hinterleg\w*|aufschreib\w*|aufbewahr\w*|festhalt\w*|notiz\w*|store\w*|save\w*|note\w*|noting|jot\w*|write\s+(?:down|it\s+down)|remember\w*|memori[sz]e\w*|keep\w*|record\w*|stash\w*|persist\w*)\b|\bschreib\w*\b.*\bauf\b|\bhalte?\b.*\bfest\b|\bleg\w*\b.*\bab\b/i;

export function suggestsStoringSecret(suggestion: string): boolean {
  if (findSecretSpans(suggestion).length > 0) return true;
  return SECRET_TERM_RE.test(suggestion) && STORE_VERB_RE.test(suggestion);
}

const CATALOG_NOUN_RE =
  /\b(workflows?|connectors?|executions?|runs?|schedules?|skills?|knowledge|knowledges?|wissensquellen|credentials?|patch[\s-]?candidates?|api[\s-]?keys?|roles?|users?|tenants?|knowledge[\s-]?sources?)\b/i;

const ENUMERATE_RESOURCE_RE = /^(?:list|show|display|view|get)\s+(?:my|all|the|our)\b/i;

const ALLOWED_SINGLE_WORDS = new Set<string>([
  "yes",
  "yeah",
  "yep",
  "yea",
  "yup",
  "sure",
  "ok",
  "okay",
  "push",
  "commit",
  "deploy",
  "stop",
  "continue",
  "check",
  "exit",
  "quit",
  "save",
  "run",
  "ship",
  "no",
  "ja",
  "nein",
  "weiter",
  "passt",
]);

const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const MARKER_RE = /\[[a-z_]+:[^\]\s]+\]/i;
const SLUG_RE = /\b[a-z0-9]+(?:_[a-z0-9]+)+\b|\b[a-z0-9]+(?:-[a-z0-9]+){2,}\b/i;

function hasIdentifier(text: string): boolean {
  return UUID_RE.test(text) || MARKER_RE.test(text) || SLUG_RE.test(text);
}

const GERMAN_ASSISTANT_VOICE_RE =
  /^(?:ich (?:kann|k\u00f6nnte|habe|hab|werde|w\u00fcrde|suche|schaue|pr\u00fcfe|zeige|helfe|denke|empfehle|schlage)\b|soll(?:en)? (?:ich|wir)\b|(?:m\u00f6chtest|willst|brauchst|hast|kannst|k\u00f6nntest|solltest) du\b|du (?:kannst|k\u00f6nntest|solltest|hast)\b|lass mich\b|hier (?:ist|s\u0069nd|findest)\b|das (?:ist|s\u0069nd|war)\b|gerne?\b|nat\u00fcrlich\b|klar,|sag (?:mir )?(?:einfach )?bescheid\b)/iu;

const REPEAT_MIN_WORDS = 4;

function words(text: string): string {
  return ` ${
    text
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.join(" ") ?? ""
  } `;
}

function repeatsAnswer(suggestion: string, answer: string): boolean {
  const wanted = words(suggestion);
  return wanted.trim().split(" ").length >= REPEAT_MIN_WORDS && words(answer).includes(wanted);
}

export function filterSuggestion(
  suggestion: string | null | undefined,
  last_answer = "",
): FilterReason | null {
  if (suggestion == null || suggestion.trim().length === 0) return "empty";

  const trimmed = suggestion.trim();
  const lower = trimmed.toLowerCase();
  const wordCount = trimmed.split(/\s+/).length;

  if (lower === "done") return "done";

  if (suggestsStoringSecret(trimmed)) return "secret_storage";

  if (
    lower === "nothing found" ||
    lower === "nothing found." ||
    lower.startsWith("nothing to suggest") ||
    lower.startsWith("no suggestion") ||
    /\bsilence is\b|\bstay(s|ing)? silent\b/.test(lower) ||
    /^\W*silence\W*$/.test(lower)
  ) {
    return "meta_text";
  }

  if (hasIdentifier(trimmed)) return "has_identifier";

  if (/^\(.*\)$/.test(trimmed) || /^\[.*\]$/.test(trimmed)) return "meta_wrapped";

  if (
    lower.startsWith("api error:") ||
    lower.startsWith("prompt is too long") ||
    lower.startsWith("request timed out") ||
    lower.startsWith("invalid api key") ||
    lower.startsWith("image was too large")
  ) {
    return "error_message";
  }

  if (/^\w+:\s/.test(trimmed)) return "prefixed_label";

  if (ENUMERATE_RESOURCE_RE.test(trimmed) && !CATALOG_NOUN_RE.test(trimmed)) {
    return "unknown_catalog";
  }

  if (wordCount < 2) {
    if (trimmed.startsWith("/")) {
    } else if (!ALLOWED_SINGLE_WORDS.has(lower)) {
      return "too_few_words";
    }
  }

  if (wordCount > 12) return "too_many_words";
  if (trimmed.length >= 100) return "too_long";

  if (/[.!?]\s+[A-Z]/.test(trimmed)) return "multiple_sentences";

  if (/[\n*]|\*\*/.test(trimmed)) return "has_formatting";

  if (
    /thanks|thank you|looks good|sounds good|that works|that worked|that's all|nice|great|perfect|makes sense|awesome|excellent/.test(
      lower,
    )
  ) {
    return "evaluative";
  }

  if (
    /^(let me|i'll|i've|i'm|i can|i would|i think|i notice|here's|here is|here are|that's|this is|this will|you can|you should|you could|sure,|of course|certainly)/i.test(
      trimmed,
    )
  ) {
    return "claude_voice";
  }
  if (GERMAN_ASSISTANT_VOICE_RE.test(trimmed)) return "claude_voice";
  if (repeatsAnswer(trimmed, last_answer)) return "repeats_answer";

  return null;
}
