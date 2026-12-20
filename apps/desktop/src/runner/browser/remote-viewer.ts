import {
  TAKEOVER_INPUTS_PER_SECOND,
  type TakeoverFrame,
  type TakeoverInput,
  TakeoverInputSchema,
} from "@shared/device/takeover.ts";
import {
  createTakeoverKeys,
  createTakeoverSeal,
  packTakeoverFrame,
  type TakeoverSeal,
} from "@shared/device/takeover-seal.ts";
import { z } from "zod";

const InputBatchSchema = z.array(TakeoverInputSchema).min(1).max(TAKEOVER_INPUTS_PER_SECOND);

export interface RemoteViewerOptions {
  readonly command_id: string;
  accept(viewer_id: string, public_key: string): Promise<boolean>;
  send(viewer_id: string, sealed: Uint8Array): Promise<boolean>;
  input(input: TakeoverInput): void;
  failed(error: unknown): void;
  pause?(ms: number): Promise<void>;
}

const RETRY_MS = 1_000;

export interface RemoteViewer {
  join(viewer_id: string, public_key: string): Promise<void>;
  frame(frame: TakeoverFrame): void;
  input(viewer_id: string, sealed: Uint8Array): Promise<void>;
  end(): void;
}

interface Viewer {
  readonly id: string;
  readonly seal: TakeoverSeal;
  shown: boolean;
}

function batchOf(bytes: Uint8Array): TakeoverInput[] {
  try {
    const parsed = InputBatchSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  } finally {
    bytes.fill(0);
  }
}

export function createRemoteViewer(options: RemoteViewerOptions): RemoteViewer {
  let viewer: Viewer | null = null;
  let wanted: string | null = null;
  let latest: TakeoverFrame | null = null;
  let waiting: TakeoverFrame | null = null;
  let sending = false;
  let reading: Promise<void> = Promise.resolve();

  const pause =
    options.pause ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const pump = () => {
    send().catch(options.failed);
  };

  const send = async () => {
    if (sending) return;
    sending = true;
    try {
      while (viewer !== null && waiting !== null) {
        const current = viewer;
        const frame = waiting;
        waiting = null;
        const sealed = await current.seal.seal(packTakeoverFrame(frame));
        const taken = await options.send(current.id, sealed).catch(() => null);
        if (viewer !== current) continue;
        if (taken === true) current.shown = true;
        else if (taken === false) viewer = null;
        else {
          waiting ??= frame;
          await pause(RETRY_MS);
        }
      }
    } finally {
      sending = false;
    }
  };

  return {
    async join(viewer_id, public_key) {
      wanted = viewer_id;
      viewer = null;
      const keys = await createTakeoverKeys();
      const seal = await createTakeoverSeal({
        side: "device",
        keys,
        peer_public_key: public_key,
        command_id: options.command_id,
        viewer_id,
      });
      const accepted = await options.accept(viewer_id, keys.public_key);
      if (!accepted || wanted !== viewer_id) return;
      viewer = { id: viewer_id, seal, shown: false };
      waiting = latest;
      pump();
    },
    frame(frame) {
      latest = frame;
      if (viewer === null) return;
      waiting = frame;
      pump();
    },
    input(viewer_id, sealed) {
      reading = reading
        .then(async () => {
          const current = viewer;
          if (current?.id !== viewer_id) return;
          const bytes = await current.seal.open(sealed);
          if (bytes === null || viewer !== current || !current.shown) return;
          for (const input of batchOf(bytes)) options.input(input);
        })
        .catch(options.failed);
      return reading;
    },
    end() {
      viewer = null;
      wanted = null;
      latest = null;
      waiting = null;
    },
  };
}
