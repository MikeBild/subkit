import { isSignedIn, type Profile, type StoreData } from "./profiles.ts";
import type { IntakeNote } from "./quick-capture-model.ts";

export interface QueuedNote {
  readonly owner: string;
  readonly note: IntakeNote;
}

export type Outbox = readonly QueuedNote[];

export const EMPTY_OUTBOX: Outbox = [];

export function outboxOwner(profile: Profile | null): string | null {
  return isSignedIn(profile) ? `${profile.id}/${profile.installationId}` : null;
}

export function signedInOwners(data: StoreData): string[] {
  return data.profiles.flatMap((profile) => outboxOwner(profile) ?? []);
}

export function endedOwners(before: StoreData, after: StoreData): string[] {
  const signedIn = signedInOwners(after);
  return signedInOwners(before).filter((owner) => !signedIn.includes(owner));
}

export function dropOwners(outbox: Outbox, owners: readonly string[]): Outbox {
  const kept = outbox.filter((entry) => !owners.includes(entry.owner));
  return kept.length === outbox.length ? outbox : kept;
}

export function enqueueNote(outbox: Outbox, owner: string, note: IntakeNote): Outbox {
  if (outbox.some((entry) => entry.note.client_request_id === note.client_request_id))
    return outbox;
  return [...outbox, { owner, note }];
}

export function noteDelivered(outbox: Outbox, requestId: string): Outbox {
  const left = outbox.filter((entry) => entry.note.client_request_id !== requestId);
  return left.length === outbox.length ? outbox : left;
}

export function waitingFor(outbox: Outbox, owner: string | null): QueuedNote[] {
  return owner === null ? [] : outbox.filter((entry) => entry.owner === owner);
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
    const { owner, note } = entry as Record<string, unknown>;
    const parsed = parseNote(note);
    if (isText(owner) && parsed) outbox = enqueueNote(outbox, owner, parsed);
  }
  return outbox;
}
