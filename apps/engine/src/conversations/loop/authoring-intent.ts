import { RECURRING_WORDS_DE, WATCH_WORDS_DE } from "@shared/i18n/authoring-phrases.ts";

const AUTHORING_VERBS = [
  "build",
  "create",
  "make",
  "start",
  "generate",
  "design",
  "author",
  "write",
  "schreibe",
  "schreib",
  "erstelle",
  "erstell",
  "erstellen",
  "baue",
  "bau",
  "bauen",
  "mache",
  "starte",
  "erzeuge",
  "erzeugen",
] as const;

const AUTHORING_NOUN = "workflows?|pipelines?";

const CONNECTOR_OBJECT_REJECT = new RegExp(
  String.raw`\b(?:${AUTHORING_VERBS.join("|")})\b\s+(?:a|an|the|new|my|some|einen|eine|ein|neuen|neue|neues|den|die|das)?\s*connectors?\b`,
  "i",
);

const ENUMERATION_PREFIX_REJECT = new RegExp(
  String.raw`\b(?:list|show|search|find|zeige|liste|suche|finde|display|enumerate)\b.{0,40}\b(?:${AUTHORING_NOUN})\b`,
  "i",
);

const PROXIMITY_WINDOW = 20;

const VERB_TO_NOUN = new RegExp(
  String.raw`\b(?:${AUTHORING_VERBS.join("|")})\b[^.;!?\n]{0,${PROXIMITY_WINDOW}}\b(?:${AUTHORING_NOUN})\b`,
  "i",
);
const NOUN_TO_VERB = new RegExp(
  String.raw`\b(?:${AUTHORING_NOUN})\b[^.;!?\n]{0,${PROXIMITY_WINDOW}}\b(?:${AUTHORING_VERBS.join("|")})\b`,
  "i",
);

const WORKFLOW_FROM_SOURCE = new RegExp(
  String.raw`\b(?:${AUTHORING_VERBS.join("|")})\b\s+(?:mir\s+)?aus\s+[^.;!?\n]{1,120}?\b(?:einen|ein|eine|neuen)\s+(?:neuen\s+)?(?:${AUTHORING_NOUN})\b`,
  "i",
);

const AUTHORING_NEGATION =
  /\b(?:(?:do|must|should)\s+not(?!\s+only\b)|don't|never|shouldn't|cannot|can't|without|nicht(?!\s+nur\b)|niemals|keinesfalls|ohne|kein(?:e|en|em|er|es)?)\b/i;

function hasUnnegatedMatch(text: string, pattern: RegExp): boolean {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  const matcher = new RegExp(pattern.source, flags);
  for (const match of text.matchAll(matcher)) {
    const index = match.index ?? 0;
    const clauseStart = Math.max(
      text.lastIndexOf(";", index - 1),
      text.lastIndexOf(".", index - 1),
      text.lastIndexOf("!", index - 1),
      text.lastIndexOf("?", index - 1),
      text.lastIndexOf("\n", index - 1),
    );
    const prefix = text.slice(Math.max(clauseStart + 1, index - 48), index);
    const candidate = text.slice(index, index + match[0].length);
    if (!AUTHORING_NEGATION.test(`${prefix}${candidate}`)) return true;
  }
  return false;
}

export function matchesPositiveWorkflowCreationPattern(text: string, pattern: RegExp): boolean {
  return hasUnnegatedMatch(text, pattern);
}

const WEEKDAYS_DE = "montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag";
const WEEKDAYS_EN = "monday|tuesday|wednesday|thursday|friday|saturday|sunday";

const RECURRING_REQUEST = new RegExp(
  String.raw`(?<!\p{L})(?:jede[nrsm]?\s+(?:${WEEKDAYS_DE}|tag|morgen|abend|woche|monat|stunde|werktag)|${RECURRING_WORDS_DE.join("|")}|every\s+(?:${WEEKDAYS_EN}|day|week|month|hour|morning|evening|weekday)|daily|weekly|monthly|hourly)(?!\p{L})`,
  "iu",
);

const WATCH_REQUEST = new RegExp(
  String.raw`(?<!\p{L})(?:${WATCH_WORDS_DE.join("|")}|watch|monitor|notify\s+me|alert\s+me|send\s+me|e?mail\s+me)(?!\p{L})`,
  "iu",
);

const TASK_OR_QUESTION =
  /(?<!\p{L})(?:aufgaben?|tasks?|agents?|agenten|warum|wieso|weshalb|why)(?!\p{L})|\?\s*$/iu;

export function matchesWorkflowAuthoringPattern(text: string): boolean {
  if (CONNECTOR_OBJECT_REJECT.test(text)) return false;
  if (ENUMERATION_PREFIX_REJECT.test(text)) return false;
  if (hasUnnegatedMatch(text, VERB_TO_NOUN) || hasUnnegatedMatch(text, NOUN_TO_VERB)) return true;
  if (hasUnnegatedMatch(text, WORKFLOW_FROM_SOURCE)) return true;
  if (TASK_OR_QUESTION.test(text)) return false;
  return hasUnnegatedMatch(text, RECURRING_REQUEST) || hasUnnegatedMatch(text, WATCH_REQUEST);
}

export function detectAuthoringIntent(message: string | null | undefined): boolean {
  if (!message) return false;
  const trimmed = message.trim();
  if (!trimmed) return false;
  return matchesWorkflowAuthoringPattern(trimmed);
}

const CONNECTOR_VERBS = [
  ...AUTHORING_VERBS,
  "add",
  "set\\s+up",
  "connect",
  "wire\\s+up",
  "hook\\s+up",
  "lege",
  "anlegen",
  "richte",
  "einrichten",
  "verbinde",
  "anbinden",
] as const;

const CONNECTOR_NOUN = String.raw`connectors?|integrations?|konnektoren?|integrationen?|mcp[\s-]?servers?`;
const CONNECTOR_MODIFIERS = String.raw`(?:(?!\b(?:${AUTHORING_NOUN})\b)[^.;!?\n]){0,80}`;

const ONBOARDING_REQUEST = /\bonboarding\b/i;

const CONNECTOR_ENUMERATION_REJECT = new RegExp(
  String.raw`\b(?:list|show|search|find|zeige|liste|suche|finde|display|enumerate|welche|which)\b.{0,40}\b(?:${CONNECTOR_NOUN})\b`,
  "i",
);

const CONNECTOR_VERB_TO_NOUN = new RegExp(
  String.raw`\b(?:${CONNECTOR_VERBS.join("|")})\b${CONNECTOR_MODIFIERS}\b(?:${CONNECTOR_NOUN})\b`,
  "i",
);
const CONNECTOR_NOUN_TO_VERB = new RegExp(
  String.raw`\b(?:${CONNECTOR_NOUN})\b${CONNECTOR_MODIFIERS}\b(?:${CONNECTOR_VERBS.join("|")})\b`,
  "i",
);

export function detectConnectorAuthoringIntent(message: string | null | undefined): boolean {
  const trimmed = message?.trim();
  if (!trimmed) return false;
  if (CONNECTOR_ENUMERATION_REJECT.test(trimmed)) return false;
  return (
    hasUnnegatedMatch(trimmed, ONBOARDING_REQUEST) ||
    hasUnnegatedMatch(trimmed, CONNECTOR_VERB_TO_NOUN) ||
    hasUnnegatedMatch(trimmed, CONNECTOR_NOUN_TO_VERB)
  );
}

const CONNECTOR_CREATION_NOUN = "connectors?|konnektoren?";

const CONNECTOR_CREATION = new RegExp(
  String.raw`\b(?:${AUTHORING_VERBS.join("|")}|set\s+up|lege|anlegen|richte|einrichten)\b${CONNECTOR_MODIFIERS}\b(?:${CONNECTOR_CREATION_NOUN})\b`,
  "i",
);

export function detectConnectorCreationIntent(message: string | null | undefined): boolean {
  const trimmed = message?.trim();
  if (!trimmed) return false;
  if (CONNECTOR_ENUMERATION_REJECT.test(trimmed)) return false;
  return hasUnnegatedMatch(trimmed, CONNECTOR_CREATION);
}

const AGENT_NOUN = "agents?|agenten|tasks?|aufgaben?";

const AGENT_ENUMERATION_REJECT = new RegExp(
  String.raw`\b(?:list|show|search|find|zeige|liste|suche|finde|display|enumerate|welche|which)\b.{0,40}\b(?:${AGENT_NOUN})\b`,
  "i",
);

const AGENT_VERBS = [
  "build",
  "create",
  "generate",
  "design",
  "author",
  "write",
  "set\\s+up",
  "erstelle",
  "erstell",
  "erstellen",
  "baue",
  "bau",
  "bauen",
  "erzeuge",
  "erzeugen",
  "schreibe",
  "schreib",
  "richte",
  "lege",
  "anlegen",
] as const;

const AGENT_VERB_TO_NOUN = new RegExp(
  String.raw`\b(?:${AGENT_VERBS.join("|")})\b[^.;!?\n]{0,${PROXIMITY_WINDOW}}\b(?:${AGENT_NOUN})\b`,
  "i",
);

export function detectAgentAuthoringIntent(message: string | null | undefined): boolean {
  const trimmed = message?.trim();
  if (!trimmed) return false;
  if (AGENT_ENUMERATION_REJECT.test(trimmed)) return false;
  if (hasUnnegatedMatch(trimmed, WORKFLOW_FROM_SOURCE)) return false;
  return hasUnnegatedMatch(trimmed, AGENT_VERB_TO_NOUN);
}

const REPAIR_VERBS = [
  "repair",
  "fix",
  "debug",
  "diagnose",
  "troubleshoot",
  "reparier(?:e|en|t)?",
  "behebe",
  "beheben",
  "diagnostizier(?:e|en)?",
  "untersuche",
] as const;

const RUN_NOUN =
  "workflows?|pipelines?|runs?|executions?|steps?|lauf|läufe|laufs|ausführung(?:en)?|schritte?s?";

const REPAIR_VERB_TO_NOUN = new RegExp(
  String.raw`\b(?:${REPAIR_VERBS.join("|")})\b[^.;!?\n]{0,${PROXIMITY_WINDOW}}(?<![\p{L}])(?:${RUN_NOUN})(?![\p{L}])`,
  "iu",
);
const REPAIR_NOUN_TO_VERB = new RegExp(
  String.raw`(?<![\p{L}])(?:${RUN_NOUN})(?![\p{L}])[^.;!?\n]{0,${PROXIMITY_WINDOW}}\b(?:${REPAIR_VERBS.join("|")})\b`,
  "iu",
);
const FAILURE_QUESTION = new RegExp(
  String.raw`\b(?:why|warum|wieso|weshalb)\b[^.;!?\n]{0,60}?(?<![\p{L}])(?:${RUN_NOUN})(?![\p{L}])[^.;!?\n]{0,60}?(?<![\p{L}])(?:fail(?:s|ed|ing)?|fehlgeschlagen|gescheitert|abgebrochen|broke|broken|kaputt)(?![\p{L}])`,
  "iu",
);

export function detectRepairIntent(message: string | null | undefined): boolean {
  const trimmed = message?.trim();
  if (!trimmed) return false;
  return (
    hasUnnegatedMatch(trimmed, REPAIR_VERB_TO_NOUN) ||
    hasUnnegatedMatch(trimmed, REPAIR_NOUN_TO_VERB) ||
    FAILURE_QUESTION.test(trimmed)
  );
}
