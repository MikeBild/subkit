export interface AttentionEntry {
  readonly id: string;
  readonly subject?: { readonly kind: string; readonly id: string } | null;
}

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
