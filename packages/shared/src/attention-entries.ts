export interface AttentionEntry {
  readonly id: string;
  readonly subject?: { readonly kind: string; readonly id: string } | null;
}

export interface NeedsYouEntry extends AttentionEntry {
  readonly kind: string;
}

export const WAITING_ON_OTHERS_KINDS: ReadonlySet<string> = new Set(["pair_approval_waiting"]);

export function attentionEntries<T extends AttentionEntry>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const entries: T[] = [];
  for (const item of items) {
    const key = item.subject ? `${item.subject.kind}:${item.subject.id}` : item.id;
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
