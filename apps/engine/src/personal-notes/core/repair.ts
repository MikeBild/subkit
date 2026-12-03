import { normalizeForQuote } from "@shared/quote-text.ts";
import type { NoteStatus } from "./status.ts";

export const STALE_AFTER_DAYS = 60;
const DAY_MS = 86_400_000;

export type RepairKind = "expired" | "stale" | "merged";
export const REPAIR_KINDS: readonly RepairKind[] = ["expired", "stale", "merged"];

export interface RepairableNote {
  readonly id: string;
  readonly area: string;
  readonly text: string;
  readonly origin: "stated" | "inferred";
  readonly status: NoteStatus;
  readonly confirmed_at: Date | null;
  readonly source_count: number;
  readonly version: number;
  readonly updated_at: Date;
  readonly expires_at: Date | null;
}

export interface RepairAction {
  readonly id: string;
  readonly expected_version: number;
  readonly reason: RepairKind;
  readonly replaced_by?: string;
}

function sameTextKey(text: string): string {
  return normalizeForQuote(text)
    .toLocaleLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, " ")
    .trim();
}

function stronger(a: RepairableNote, b: RepairableNote): RepairableNote {
  if ((a.confirmed_at !== null) !== (b.confirmed_at !== null)) return a.confirmed_at ? a : b;
  if (a.source_count !== b.source_count) return a.source_count > b.source_count ? a : b;
  if (a.updated_at.getTime() !== b.updated_at.getTime())
    return a.updated_at.getTime() > b.updated_at.getTime() ? a : b;
  return a.id < b.id ? a : b;
}

export function planRepair(
  notes: readonly RepairableNote[],
  now: Date,
  kinds: readonly RepairKind[] = REPAIR_KINDS,
): RepairAction[] {
  const actions: RepairAction[] = [];
  const archived = new Set<string>();
  const archive = (note: RepairableNote, reason: RepairKind, replaced_by?: string) => {
    archived.add(note.id);
    actions.push({
      id: note.id,
      expected_version: note.version,
      reason,
      ...(replaced_by ? { replaced_by } : {}),
    });
  };
  if (kinds.includes("expired"))
    for (const note of notes)
      if (note.expires_at && note.expires_at.getTime() <= now.getTime()) archive(note, "expired");
  if (kinds.includes("stale"))
    for (const note of notes)
      if (
        !archived.has(note.id) &&
        note.origin === "inferred" &&
        note.confirmed_at === null &&
        note.status === "mentioned_once" &&
        now.getTime() - note.updated_at.getTime() >= STALE_AFTER_DAYS * DAY_MS
      )
        archive(note, "stale");
  if (kinds.includes("merged")) {
    const kept = new Map<string, RepairableNote>();
    for (const note of notes) {
      if (archived.has(note.id)) continue;
      const key = `${note.area}\u0000${sameTextKey(note.text)}`;
      const other = kept.get(key);
      if (!other) {
        kept.set(key, note);
        continue;
      }
      const keep = stronger(other, note);
      const drop = keep === other ? note : other;
      kept.set(key, keep);
      archive(drop, "merged", keep.id);
    }
  }
  return actions;
}
