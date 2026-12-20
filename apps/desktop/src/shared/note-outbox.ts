import type { IntakeNote } from "./quick-capture-model.ts";

/** A quick note captured while the server was unreachable, kept until it is delivered. */
export interface QueuedNote {
  readonly profileId: string;
  readonly note: IntakeNote;
}

export type Outbox = readonly QueuedNote[];

export const EMPTY_OUTBOX: Outbox = [];

export function enqueueNote(outbox: Outbox, profileId: string, note: IntakeNote): Outbox {
  if (outbox.some((entry) => entry.note.client_request_id === note.client_request_id))
    return outbox;
  return [...outbox, { profileId, note }];
}

export function noteDelivered(outbox: Outbox, requestId: string): Outbox {
  const left = outbox.filter((entry) => entry.note.client_request_id !== requestId);
  return left.length === outbox.length ? outbox : left;
}

export function waitingFor(outbox: Outbox, profileId: string | null): QueuedNote[] {
  return profileId === null ? [] : outbox.filter((entry) => entry.profileId === profileId);
}

const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0;

function parseNote(raw: unknown): IntakeNote | null {
  if (!raw || typeof raw !== "object") return null;
  const note = raw as Record<string, unknown>;
  const { client_request_id, title, body, captured_at } = note;
  if (!isText(client_request_id) || typeof title !== "string" || !isText(body)) return null;
  if (!isText(captured_at)) return null;
  return {
    client_request_id,
    ...(note.independent_note === true ? { independent_note: true as const } : {}),
    title,
    body,
    captured_at,
  };
}

export function parseOutbox(raw: unknown): Outbox {
  if (!Array.isArray(raw)) return EMPTY_OUTBOX;
  let outbox = EMPTY_OUTBOX;
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { profileId, note } = entry as Record<string, unknown>;
    const parsed = parseNote(note);
    if (isText(profileId) && parsed) outbox = enqueueNote(outbox, profileId, parsed);
  }
  return outbox;
}
