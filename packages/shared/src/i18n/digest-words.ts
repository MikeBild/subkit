export type DigestLocale = "de" | "en";

export type DigestClass = "stopped" | "failing" | "decide";

export interface DigestWords {
  classWord: Record<DigestClass, string>;
  unread: (sources: readonly string[]) => string;
  nothingReadable: (unread: string) => string;
  allClear: string;
  needsAttention: (count: number, byClass: readonly string[], unread: string) => string;
  other: (count: number) => string;
  byCategory: (shown: readonly string[]) => string;
  failures: (count: number) => string;
  fixes: (count: number) => string;
  skills: (count: number) => string;
  intake: (count: number) => string;
  step: (id: string, code: string | null) => string;
  stepsBlocked: (count: number) => string;
  remedy: (kind: string) => string;
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const en: DigestWords = {
  classWord: { stopped: "stopped", failing: "failing", decide: "to decide" },
  unread: (sources) => (sources.length > 0 ? ` Could not read: ${sources.join(", ")}.` : ""),
  nothingReadable: (unread) => `Nothing needs your attention in what could be read.${unread}`,
  allClear: "All clear — nothing needs your attention.",
  needsAttention: (n, byClass, unread) =>
    `Needs attention: ${count(n, "item", "items")} (${byClass.join(", ")}).${unread}`,
  other: (n) => `other ${n}`,
  byCategory: (shown) => `by category: ${shown.join(" | ")}`,
  failures: (n) => count(n, "failure", "failures"),
  fixes: (n) => count(n, "fix", "fixes"),
  skills: (n) => count(n, "skill proposal", "skill proposals"),
  intake: (n) => count(n, "collected item to review", "collected items to review"),
  step: (id, code) => `step "${id}"${code ? ` ${code}` : ""}`,
  stepsBlocked: (n) => `${n} steps blocked`,
  remedy: (kind) => `remedy: ${kind}`,
};

const de: DigestWords = {
  classWord: { stopped: "gestoppt", failing: "mit Fehlern", decide: "zu entscheiden" },
  unread: (sources) => (sources.length > 0 ? ` Nicht lesbar: ${sources.join(", ")}.` : ""),
  nothingReadable: (unread) => `Im Lesbaren braucht dich nichts.${unread}`,
  allClear: "Alles im Lot – nichts braucht dich.",
  needsAttention: (n, byClass, unread) =>
    `Braucht dich: ${count(n, "Punkt", "Punkte")} (${byClass.join(", ")}).${unread}`,
  other: (n) => `weitere ${n}`,
  byCategory: (shown) => `nach Kategorie: ${shown.join(" | ")}`,
  failures: (n) => count(n, "Fehler", "Fehler"),
  fixes: (n) => count(n, "Korrektur", "Korrekturen"),
  skills: (n) => count(n, "Skill-Vorschlag", "Skill-Vorschläge"),
  intake: (n) => count(n, "gesammelter Punkt zum Prüfen", "gesammelte Punkte zum Prüfen"),
  step: (id, code) => `Schritt „${id}“${code ? ` ${code}` : ""}`,
  stepsBlocked: (n) => `${n} Schritte blockiert`,
  remedy: (kind) => `Abhilfe: ${kind}`,
};

export const DIGEST_WORDS = { de, en } as const satisfies Record<DigestLocale, DigestWords>;
