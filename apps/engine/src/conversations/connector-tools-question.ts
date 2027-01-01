const TOOLS = String.raw`(?:mcp[\s-]?)?(?:tools?|werkzeuge?[ns]?)`;
const USE = "use|using|call|calling|run|running";
const CATALOG_PLURALS = "connectors|integrations|workflows";

const TOOLS_RE = new RegExp(String.raw`\b${TOOLS}\b`, "i");
const CONNECTOR_RE = /\b(?:connectors?|integrations?|konnektor(?:en|s)?)\b/i;
const REMOTE_SERVER_RE =
  /(?<!\b(?:subkit|your|dein(?:e[mnrs]?)?|eure?[mnrs]?)(?:['’]?s)?[\s-]{1,3})\bmcp[\s-]?servers?\b/i;
const ASKS_RE =
  /\b(?:which|what|list|show|name|how\s+many|welche[mnrs]?|was|liste|zeige?|nenne?|gib|wie\s*viele|anzahl)\b/i;

const MENTIONS_BESIDE_THE_QUESTION = [
  new RegExp(
    String.raw`\b(?:without|with\s+no|ohne)\s+(?:(?:${USE}|any|the|die|weitere)\s+){0,2}${TOOLS}\b`,
    "gi",
  ),
  new RegExp(
    String.raw`\b(?:do\s+not|don['’]t|never)\s+(?:${USE})\s+(?:(?:any|the|your)\s+)?${TOOLS}\b`,
    "gi",
  ),
  new RegExp(
    String.raw`\b(?:nutze|benutze|verwende|rufe?|starte)\s+(?:\S+\s+)?keine?\s+${TOOLS}\b`,
    "gi",
  ),
  new RegExp(
    String.raw`\b(?:${CATALOG_PLURALS})\s*(?:,|&|and|or|und|oder)\s*(?:(?:my|all|meine|alle)\s+)?${TOOLS}\b`,
    "gi",
  ),
  new RegExp(
    String.raw`\b${TOOLS}\s*(?:,|&|and|or|und|oder)\s*(?:(?:my|all|meine|alle)\s+)?(?:${CATALOG_PLURALS})\b`,
    "gi",
  ),
];

export function mentionsConnectorTools(text: string): boolean {
  if (!CONNECTOR_RE.test(text) && !REMOTE_SERVER_RE.test(text)) return false;
  const question = MENTIONS_BESIDE_THE_QUESTION.reduce(
    (rest, mention) => rest.replace(mention, " "),
    text,
  );
  return TOOLS_RE.test(question);
}

export function asksForConnectorTools(text: string): boolean {
  return ASKS_RE.test(text) && mentionsConnectorTools(text);
}
