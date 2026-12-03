import type { NoteArea } from "@/features/notes/api/notes-api";
import type { NotesKey } from "./notes-copy";

export type NotKeptReason =
  | "not_own_words"
  | "secret"
  | "limit"
  | "already_known"
  | "invalid_expiry"
  | "nothing_found";

export interface KeptNoteView {
  id: string;
  area: NoteArea;
  abstract: string;
  kind: "created" | "updated" | "confirmed";
}

export type NoteResult =
  | { outcome: "kept"; notes: KeptNoteView[] }
  | { outcome: "nothing_kept"; reasons: NotKeptReason[] }
  | { outcome: "failed"; code: "notes_writer_failed" | "notes_switched_off" };

const REASONS = new Set<NotKeptReason>([
  "not_own_words",
  "secret",
  "limit",
  "already_known",
  "invalid_expiry",
  "nothing_found",
]);
const KINDS = new Set<KeptNoteView["kind"]>(["created", "updated", "confirmed"]);
const AREAS = new Set<NoteArea>(["about", "preferences", "people", "routines", "lessons"]);

export const NOT_KEPT_LABEL: Record<NotKeptReason, NotesKey> = {
  not_own_words: "notes.result.reason.not_own_words",
  secret: "notes.result.reason.secret",
  limit: "notes.result.reason.limit",
  already_known: "notes.result.reason.already_known",
  invalid_expiry: "notes.result.reason.invalid_expiry",
  nothing_found: "notes.result.reason.nothing_found",
};

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function keptNote(value: unknown): KeptNoteView[] {
  if (!record(value)) return [];
  const { id, area, abstract, kind } = value;
  if (typeof id !== "string" || typeof abstract !== "string") return [];
  if (!AREAS.has(area as NoteArea) || !KINDS.has(kind as KeptNoteView["kind"])) return [];
  return [{ id, area: area as NoteArea, abstract, kind: kind as KeptNoteView["kind"] }];
}

export function noteResultOf(toolName: string, state: string, output: unknown): NoteResult | null {
  if (toolName !== "remember_for_me" || state !== "output-available" || !record(output))
    return null;
  if (output.ok === false) {
    const code = output.error_code;
    return code === "notes_writer_failed" || code === "notes_switched_off"
      ? { outcome: "failed", code }
      : null;
  }
  const data = output.data;
  if (!record(data)) return null;
  if (data.outcome === "kept" && Array.isArray(data.notes)) {
    const notes = data.notes.flatMap(keptNote);
    return notes.length > 0 ? { outcome: "kept", notes } : null;
  }
  if (data.outcome === "nothing_kept" && Array.isArray(data.reasons)) {
    const reasons = data.reasons.filter((reason): reason is NotKeptReason =>
      REASONS.has(reason as NotKeptReason),
    );
    return { outcome: "nothing_kept", reasons: reasons.length > 0 ? reasons : ["nothing_found"] };
  }
  return null;
}
