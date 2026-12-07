export const HISTORY_LIMIT = 50;
export const HISTORY_TEXT_MAX = 4000;

export interface HistoryEntry {
  text: string;
  at: number;
}

export interface HistoryCursor {
  index: number;
  draft: string;
  recalled: string | null;
}

export const HISTORY_IDLE: HistoryCursor = { index: -1, draft: "", recalled: null };

export interface HistoryKeyInput {
  key: string;
  value: string;
  selectionStart: number;
  selectionEnd: number;
  modified: boolean;
  composing: boolean;
  blocked: boolean;
}

export interface HistoryMove {
  cursor: HistoryCursor;
  value: string;
}

export function historyText(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > HISTORY_TEXT_MAX) return null;
  return trimmed;
}

export function pushHistory(
  entries: readonly HistoryEntry[],
  text: string,
  at: number,
  limit = HISTORY_LIMIT,
): HistoryEntry[] {
  const kept = historyText(text);
  if (kept === null) return [...entries];
  return [{ text: kept, at }, ...entries.filter((entry) => entry.text !== kept)].slice(0, limit);
}

export function mergeHistory(
  sources: readonly (readonly HistoryEntry[])[],
  limit = HISTORY_LIMIT,
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  const ordered = sources
    .flat()
    .flatMap((entry) => {
      const text = historyText(entry.text);
      return text === null ? [] : [{ text, at: Number.isFinite(entry.at) ? entry.at : 0 }];
    })
    .sort((left, right) => right.at - left.at);
  for (const entry of ordered) {
    if (seen.has(entry.text)) continue;
    seen.add(entry.text);
    merged.push(entry.text);
    if (merged.length === limit) break;
  }
  return merged;
}

export function parseHistory(raw: string | null, limit = HISTORY_LIMIT): HistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is HistoryEntry =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as HistoryEntry).text === "string" &&
          typeof (item as HistoryEntry).at === "number" &&
          historyText((item as HistoryEntry).text) !== null,
      )
      .map((item) => ({ text: item.text, at: item.at }))
      .slice(0, limit);
  } catch {
    return [];
  }
}

export function caretOnFirstLine(value: string, start: number, end: number): boolean {
  return start === end && !value.slice(0, start).includes("\n");
}

export function caretOnLastLine(value: string, start: number, end: number): boolean {
  return start === end && !value.slice(end).includes("\n");
}

export function historyBrowsing(cursor: HistoryCursor, value: string): boolean {
  return cursor.recalled !== null && cursor.recalled === value;
}

function positionOf(cursor: HistoryCursor, entries: readonly string[]): number {
  const found = cursor.recalled === null ? -1 : entries.indexOf(cursor.recalled);
  return found >= 0 ? found : Math.min(cursor.index, entries.length - 1);
}

function recall(cursor: HistoryCursor, entries: readonly string[], index: number): HistoryMove {
  const text = entries[index] ?? "";
  return { cursor: { index, draft: cursor.draft, recalled: text }, value: text };
}

function restore(cursor: HistoryCursor): HistoryMove {
  return { cursor: HISTORY_IDLE, value: cursor.draft };
}

export function historyKey(
  cursor: HistoryCursor,
  entries: readonly string[],
  input: HistoryKeyInput,
): HistoryMove | null {
  if (input.composing || input.blocked || input.modified) return null;
  const active = historyBrowsing(cursor, input.value);
  const { value, selectionStart, selectionEnd } = input;
  if (input.key === "ArrowUp") {
    if (!caretOnFirstLine(value, selectionStart, selectionEnd)) return null;
    if (active) {
      const next = positionOf(cursor, entries) + 1;
      return next < entries.length ? recall(cursor, entries, next) : null;
    }
    const first = entries.findIndex((entry) => entry !== value);
    if (first < 0) return null;
    return recall({ ...HISTORY_IDLE, draft: value }, entries, first);
  }
  if (!active) return null;
  if (input.key === "ArrowDown") {
    if (!caretOnLastLine(value, selectionStart, selectionEnd)) return null;
    const next = positionOf(cursor, entries) - 1;
    if (next < 0 || entries[next] === cursor.draft) return restore(cursor);
    return recall(cursor, entries, next);
  }
  if (input.key === "Escape") return restore(cursor);
  return null;
}
