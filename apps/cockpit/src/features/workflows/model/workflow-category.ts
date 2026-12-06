export const UNCATEGORIZED = "other";

const UPPER_CASE = new Set([
  "ai",
  "api",
  "crm",
  "csv",
  "erp",
  "hr",
  "it",
  "llm",
  "mcp",
  "oss",
  "pdf",
  "qa",
  "seo",
  "sms",
  "sql",
  "ui",
  "url",
  "ux",
]);

const JOINING_WORDS = new Set([
  "a",
  "an",
  "and",
  "auf",
  "der",
  "die",
  "das",
  "for",
  "für",
  "im",
  "in",
  "mit",
  "of",
  "oder",
  "or",
  "the",
  "to",
  "und",
  "von",
  "with",
  "zu",
  "zum",
  "zur",
]);

const PROPER_NAMES: Readonly<Record<string, string>> = { subkit: "SubKit" };

function humanizeWord(word: string, first: boolean): string {
  const lower = word.toLowerCase();
  if (UPPER_CASE.has(lower)) return lower.toUpperCase();
  if (!first && JOINING_WORDS.has(lower)) return lower;
  const proper = PROPER_NAMES[lower];
  if (proper) return proper;
  return `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
}

export function humanizeCategory(category: string, uncategorized: string): string {
  if (!category.trim() || category === UNCATEGORIZED) return uncategorized;
  const tokens = category.split(/([-_\s]+)/);
  let label = "";
  for (let index = 0; index < tokens.length; index += 2) {
    const word = tokens[index] ?? "";
    if (!word) continue;
    const separator = tokens[index - 1] ?? "";
    if (label) label += separator === "-" && /^\d/.test(word) ? "-" : " ";
    label += humanizeWord(word, !label);
  }
  return label;
}
