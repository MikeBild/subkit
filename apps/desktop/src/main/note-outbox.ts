import {
  EMPTY_OUTBOX,
  noteDelivered,
  type Outbox,
  parseOutbox,
  waitingFor,
} from "../shared/note-outbox.ts";
import type { IntakeNote } from "../shared/quick-capture-model.ts";
import { JsonFile } from "./store.ts";

export type SaveResult = { readonly ok: true } | { readonly ok: false; readonly error: unknown };

export interface NoteOutbox {
  readonly entries: Outbox;
  save(change: (outbox: Outbox) => Outbox): SaveResult;
}

export interface OutboxDelivery {
  readonly outbox: NoteOutbox;
  target(): { owner: string; createNote(note: IntakeNote): Promise<string> } | null;
  delivered(itemId: string, note: IntakeNote, owner: string): void;
  onError(error: unknown): void;
}

export function outboxSender(delivery: OutboxDelivery): () => Promise<void> {
  let running: Promise<void> | null = null;
  const run = async () => {
    for (;;) {
      const target = delivery.target();
      const next = target ? waitingFor(delivery.outbox.entries, target.owner)[0] : undefined;
      if (!target || !next) return;
      const { note } = next;
      const { owner } = target;
      let itemId: string;
      try {
        itemId = await target.createNote(note);
      } catch (error) {
        delivery.onError(error);
        return;
      }
      const saved = delivery.outbox.save((outbox) => noteDelivered(outbox, note.client_request_id));
      delivery.delivered(itemId, note, owner);
      if (!saved.ok) {
        delivery.onError(saved.error);
        return;
      }
    }
  };
  let again = false;
  const loop = async () => {
    do {
      again = false;
      await run();
    } while (again);
  };
  return () => {
    if (running) {
      again = true;
      return running;
    }
    running = loop().finally(() => {
      running = null;
    });
    return running;
  };
}

export class NoteOutboxFile implements NoteOutbox {
  private current: Outbox = EMPTY_OUTBOX;

  private readonly file: JsonFile;

  constructor(path: string) {
    this.file = new JsonFile(path, Array.isArray);
  }

  load(): void {
    this.current = parseOutbox(this.file.read());
  }

  get entries(): Outbox {
    return this.current;
  }

  save(change: (outbox: Outbox) => Outbox): SaveResult {
    const next = change(this.current);
    if (next === this.current) return { ok: true };
    try {
      this.file.write(next);
    } catch (error) {
      return { ok: false, error };
    }
    this.current = next;
    return { ok: true };
  }
}
