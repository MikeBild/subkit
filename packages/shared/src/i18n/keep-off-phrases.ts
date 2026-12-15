const TARGET_DE = String.raw`(?:ihn|es|sie|(?:den|diesen)\s+(?:workflow|zeitplan|entwurf)|(?:die|diese)\s+(?:neue\s+)?(?:version|aufgabe)|version\s+\d+)`;
const TARGET_EN = String.raw`(?:it|this|them|(?:the|this)\s+(?:new\s+)?(?:workflow|version|schedule|draft|task)|version\s+\d+)`;
const NEVER_DE = String.raw`(?:nicht|niemals|keinesfalls|noch\s+nicht)`;
const NEVER_EN = String.raw`(?:do\s+not|don't|never|must\s+not)`;
const LIVE_VERB_DE = String.raw`(?:einschalten|anwenden|aktivieren|scharf\s*schalten|live\s+schalten)`;
const pattern = (source: string) => new RegExp(source, "iu");

const LIVE_QUALIFIER = String.raw`(?:live|production|produktiv\w*|real|echt\w*|im\s+echtbetrieb|for\s+real|in\s+production)`;
const LIVE_ONLY_RUN_NEGATION_SOURCE = [
  String.raw`\b${NEVER_EN}\s+(?:start|run|execute|trigger)\s+(?:a\s+|any\s+|the\s+)?${LIVE_QUALIFIER}[-\s]?(?:run|execution)s?\b`,
  String.raw`\b${NEVER_EN}\s+(?:start|run|execute|trigger)\s+${TARGET_EN}\s+${LIVE_QUALIFIER}\b`,
  String.raw`\b${NEVER_DE}\s+(?:\w+\s+){0,2}?${LIVE_QUALIFIER}\s+(?:ausführen|ausfuehren|starten|laufen\s+lassen)\b`,
  String.raw`\b(?:starte|führe|fuehre)\s+${TARGET_DE}\s+(?:\w+\s+){0,2}?${NEVER_DE}\s+${LIVE_QUALIFIER}\b`,
].join("|");

export const LIVE_ONLY_RUN_NEGATION = new RegExp(LIVE_ONLY_RUN_NEGATION_SOURCE, "giu");

const KEEP_OFF_INSTRUCTIONS = [
  pattern(String.raw`(?:^|[,.;:]\s*|\b(?:bitte|aber|und|jetzt)\s+)${NEVER_DE}\s+${LIVE_VERB_DE}\b`),
  pattern(String.raw`\b${TARGET_DE}\s+(?:\w+\s+){0,2}?${NEVER_DE}\s+${LIVE_VERB_DE}\b`),
  pattern(String.raw`\bschalt\w*\s+${TARGET_DE}\s+(?:\w+\s+){0,2}?${NEVER_DE}\s+(?:\w+\s+)?ein\b`),
  pattern(String.raw`\bwende\w*\s+${TARGET_DE}\s+(?:\w+\s+){0,2}?${NEVER_DE}\s+an\b`),
  pattern(String.raw`\baktivier\w*\s+${TARGET_DE}\s+(?:\w+\s+){0,2}?${NEVER_DE}\b`),
  /\bkein(?:e|en)?\s+(?:live[-\s]?runs?|echt(?:lauf|betrieb|en\s+run)|run_workflow|abschlusskarte)\b/iu,
  /\brun_workflow\s+(?:nicht|not|no)\b/iu,
  /\bals\s+(?:inaktive[nrs]?|deaktivierte[nrs]?)\s+entwurf\b/iu,
  pattern(String.raw`\b${NEVER_EN}\s+(?:turn|switch)\s+${TARGET_EN}\s+on\b`),
  pattern(String.raw`\b${NEVER_EN}\s+(?:turn|switch)\s+on\s+${TARGET_EN}\b`),
  pattern(String.raw`\b${NEVER_EN}\s+(?:enable|apply|activate)\s+${TARGET_EN}\b`),
  pattern(
    String.raw`\b${NEVER_EN}\s+(?:enable|apply|activate|turn\s+(?:it\s+)?on)\s+(?:yet|now|for\s+now)\b`,
  ),
  pattern(
    String.raw`\b(?:keep|leave)\s+${TARGET_EN}\s+(?:switched\s+off|turned\s+off|off|disabled|inactive)\b`,
  ),
  /\bno\s+(?:live\s+runs?|final\s+card|run_workflow)\b/iu,
  /\bas\s+an?\s+(?:disabled|inactive)\s+draft\b/iu,
  pattern(LIVE_ONLY_RUN_NEGATION_SOURCE),
] as const;

const PREVIEW_MENTION =
  /\b(?:probe|pr(?:ü|ue)f|test|trocken)[-\s]?(?:run|lauf|durchlauf)\w*|\b(?:probe|test)l(?:ä|ae|a)uf\w*|\b(?:dry|trial|test)[-\s_]?runs?\b|\bdry_run_\w+|\brun[-\s]?status\b|\bpreview\w*|\bvorschau\b/iu;

const LIVE_MARKER =
  /\b(?:echtbetrieb|echtlauf|live|produktiv|production|einschalten|enable|scharf)\b|\bschalt\w*\b.{0,40}\bein\b|\bturn\w*\b.{0,30}\bon\b|\bim\s+echten\b/iu;

function statementsOf(text: string): string {
  return text
    .split(/(?<=[.!?;\n])\s*/u)
    .filter((sentence) => !sentence.trim().endsWith("?"))
    .join(" ");
}

export function keepsWorkflowOff(text: string): boolean {
  const statements = statementsOf(text);
  return KEEP_OFF_INSTRUCTIONS.some((pattern) => pattern.test(statements));
}

export function mentionsPreviewOnly(text: string): boolean {
  return PREVIEW_MENTION.test(text) && !LIVE_MARKER.test(text);
}

export function mentionsPreview(text: string): boolean {
  return PREVIEW_MENTION.test(text);
}
