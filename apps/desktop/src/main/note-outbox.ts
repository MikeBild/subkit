import {
  EMPTY_OUTBOX,
  noteDelivered,
  type Outbox,
  parseOutbox,
  waitingFor,
} from "../shared/note-outbox.ts";
import type { IntakeNote } from "../shared/quick-capture-model.ts";
import { readJson, writeJsonAtomic } from "./store.ts";

export interface NoteOutbox {
  readonly entries: Outbox;
  update(change: (outbox: Outbox) => Outbox): void;
}

export interface OutboxDelivery {
  readonly outbox: NoteOutbox;
  /** The active workspace and its API while it is reachable, otherwise null. */
  target(): { profileId: string; createNote(note: IntakeNote): Promise<string> } | null;
  delivered(itemId: string, note: IntakeNote): void;
  onError(error: unknown): void;
}

/**
 * Sends the waiting notes of the active workspace one after another with their original
 * client_request_id, so the server files each exactly once even when an earlier try reached
 * it. A failure keeps that note and the rest for the next reconnect. Concurrent calls share
 * one run.
 */
export function outboxSender(delivery: OutboxDelivery): () => Promise<void> {
  let running: Promise<void> | null = null;
  const run = async () => {
    for (;;) {
      const target = delivery.target();
      const next = target ? waitingFor(delivery.outbox.entries, target.profileId)[0] : undefined;
      if (!target || !next) return;
      const { note } = next;
      let itemId: string;
      try {
        itemId = await target.createNote(note);
      } catch (error) {
        delivery.onError(error);
        return;
      }
      delivery.outbox.update((outbox) => noteDelivered(outbox, note.client_request_id));
      delivery.delivered(itemId, note);
    }
  };
  return () => {
    running ??= run().finally(() => {
      running = null;
    });
    return running;
  };
}

/** Quick notes that wait for the server, kept on disk so a restart does not lose them. */
export class NoteOutboxFile implements NoteOutbox {
  private current: Outbox = EMPTY_OUTBOX;

  constructor(
    private readonly path: string,
    private readonly onError: (error: unknown) => void,
  ) {}

  load(): void {
    this.current = parseOutbox(readJson(this.path));
  }

  get entries(): Outbox {
    return this.current;
  }

  update(change: (outbox: Outbox) => Outbox): void {
    const next = change(this.current);
    if (next === this.current) return;
    this.current = next;
    try {
      writeJsonAtomic(this.path, next);
    } catch (error) {
      this.onError(error);
    }
  }
}
