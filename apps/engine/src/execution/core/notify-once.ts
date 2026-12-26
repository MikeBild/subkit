import { createHash } from "node:crypto";
import { normalizeResultUrl } from "./web-search.ts";

export const NOTIFY_ONCE_DEFAULT_TTL_DAYS = 180;
export const NOTIFY_ONCE_MAX_TTL_DAYS = 3650;
export const NOTIFY_ONCE_LEDGER_CAP = 5000;
export const NOTIFY_ONCE_UNKEYED = "notify_once_unkeyed";
export const NOTIFY_ONCE_COMMIT_FAILED = "notify_once_commit_failed";
export const NOTIFY_ONCE_PENDING_SCOPE = "$notify_once";

const LEDGER_PREFIX = "$notify_once:";
const DAY_MS = 86_400_000;
const DEFAULT_KEY_FIELDS = ["id", "url", "link"] as const;

export interface NotifyOnceLedger {
  version: 1;
  sent: Record<string, string>;
}

export interface NotifyOncePending {
  step_id: string;
  keys: string[];
  ttl_days: number;
}

export interface NotifyOnceSelection {
  items: unknown[];
  keys: string[];
  already_sent: number;
  unkeyed: number;
}

export function notifyOnceLedgerKey(stepId: string): string {
  return `${LEDGER_PREFIX}${stepId}`;
}

export function isNotifyOnceLedgerKey(key: string): boolean {
  return key.startsWith(LEDGER_PREFIX);
}

export function notifyOnceStoredKey(raw: string): string {
  return createHash("sha256").update(normalizeResultUrl(raw)).digest("hex");
}

function keyText(value: unknown): string | null {
  if (typeof value === "string") return value.trim().length > 0 ? value.trim() : null;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function fieldValue(item: Record<string, unknown>, path: string): unknown {
  let current: unknown = item;
  for (const part of path.split(".")) {
    if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

export function notifyOnceItemKey(item: unknown, field: string | undefined): string | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return field === undefined ? keyText(item) : null;
  }
  const record = item as Record<string, unknown>;
  for (const candidate of field === undefined ? DEFAULT_KEY_FIELDS : [field]) {
    const text = keyText(fieldValue(record, candidate));
    if (text !== null) return text;
  }
  return null;
}

export function readNotifyOnceLedger(value: unknown): NotifyOnceLedger {
  const sent: Record<string, string> = {};
  const raw = (value as { sent?: unknown } | null | undefined)?.sent;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, at] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof at === "string" && Number.isFinite(Date.parse(at))) sent[key] = at;
    }
  }
  return { version: 1, sent };
}

function withinTtl(at: string, now: Date, ttlDays: number): boolean {
  return now.getTime() - Date.parse(at) < ttlDays * DAY_MS;
}

export function selectNotifyOnce(input: {
  items: readonly unknown[];
  key: string | undefined;
  ledger: NotifyOnceLedger;
  now: Date;
  ttl_days: number;
}): NotifyOnceSelection {
  const seen = new Set<string>();
  const items: unknown[] = [];
  const keys: string[] = [];
  let alreadySent = 0;
  let unkeyed = 0;
  for (const item of input.items) {
    const raw = notifyOnceItemKey(item, input.key);
    if (raw === null) {
      unkeyed += 1;
      continue;
    }
    const stored = notifyOnceStoredKey(raw);
    if (seen.has(stored)) continue;
    seen.add(stored);
    const at = input.ledger.sent[stored];
    if (at !== undefined && withinTtl(at, input.now, input.ttl_days)) {
      alreadySent += 1;
      continue;
    }
    items.push(item);
    keys.push(stored);
  }
  return { items, keys, already_sent: alreadySent, unkeyed };
}

export function recordNotifyOnce(input: {
  ledger: NotifyOnceLedger;
  keys: readonly string[];
  now: Date;
  ttl_days: number;
  cap?: number;
}): NotifyOnceLedger {
  const at = input.now.toISOString();
  const entries = Object.entries(input.ledger.sent).filter(([, sentAt]) =>
    withinTtl(sentAt, input.now, input.ttl_days),
  );
  const merged = new Map(entries);
  for (const key of input.keys) merged.set(key, at);
  const newest = [...merged.entries()]
    .sort((left, right) => Date.parse(right[1]) - Date.parse(left[1]))
    .slice(0, input.cap ?? NOTIFY_ONCE_LEDGER_CAP);
  return { version: 1, sent: Object.fromEntries(newest) };
}

export function addNotifyOncePending(
  current: unknown,
  commitAfter: string,
  pending: NotifyOncePending,
): Record<string, NotifyOncePending[]> {
  const map =
    current && typeof current === "object" && !Array.isArray(current)
      ? { ...(current as Record<string, NotifyOncePending[]>) }
      : {};
  const others = (map[commitAfter] ?? []).filter((entry) => entry.step_id !== pending.step_id);
  map[commitAfter] = [...others, pending];
  return map;
}

export function takeNotifyOncePending(
  current: unknown,
  stepId: string,
): { pending: NotifyOncePending[]; rest: Record<string, NotifyOncePending[]> } {
  if (!current || typeof current !== "object" || Array.isArray(current)) {
    return { pending: [], rest: {} };
  }
  const { [stepId]: pending, ...rest } = current as Record<string, NotifyOncePending[]>;
  return { pending: Array.isArray(pending) ? pending : [], rest };
}
