export interface AttentionEntry {
  readonly id: string;
  readonly subject?: { readonly kind: string; readonly id: string } | null;
}

export interface NeedsYouEntry extends AttentionEntry {
  readonly kind: string;
}

export const WAITING_ON_OTHERS_KINDS: ReadonlySet<string> = new Set(["pair_approval_waiting"]);

const entryKey = (item: AttentionEntry): string =>
  item.subject ? `${item.subject.kind}:${item.subject.id}` : item.id;

export function sameEntry<T extends AttentionEntry>(items: readonly T[], entry: T): T[] {
  const others = items.filter((item) => item.id !== entry.id && entryKey(item) === entryKey(entry));
  return [entry, ...others];
}

export function attentionEntries<T extends AttentionEntry>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const entries: T[] = [];
  for (const item of items) {
    const key = entryKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(item);
  }
  return entries;
}

export function needsYouEntries<T extends NeedsYouEntry>(items: readonly T[]): T[] {
  return attentionEntries(items).filter((item) => !WAITING_ON_OTHERS_KINDS.has(item.kind));
}

export function needsYouCount(items: readonly NeedsYouEntry[]): number {
  return needsYouEntries(items).length;
}

export const INTAKE_REASON = "intake_collected";

export interface InboxCountEntry extends AttentionEntry {
  readonly reason: string;
  readonly counts?:
    | {
        readonly intake?: number | undefined;
        readonly intake_entries?: number | undefined;
      }
    | undefined;
}

export function inboxEntryCount(items: readonly InboxCountEntry[]): number {
  return attentionEntries(items).reduce(
    (sum, item) =>
      sum +
      (item.reason === INTAKE_REASON
        ? Math.max(1, item.counts?.intake_entries ?? item.counts?.intake ?? 1)
        : 1),
    0,
  );
}
