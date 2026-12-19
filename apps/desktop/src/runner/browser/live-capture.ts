import type { DeviceCommand, DeviceCommandKind, DeviceResult } from "@shared/device/protocol.ts";

export const CAPTURE_INTERVAL_MS = 1000;

const CAPTURED: ReadonlySet<DeviceCommandKind> = new Set<DeviceCommandKind>([
  "browser.open",
  "browser.press",
  "browser.fill",
  "browser.wait",
  "browser.sign_in",
]);

const READS: ReadonlySet<DeviceCommandKind> = new Set<DeviceCommandKind>([
  "browser.snapshot",
  "browser.extract",
]);

export type LiveImage =
  | { readonly ok: true; readonly png: Uint8Array }
  | { readonly ok: false; readonly reason: "secure_focus" | "unavailable" };

export interface LiveCaptureOptions {
  shoot(command: DeviceCommand): Promise<LiveImage>;
  emit(command: DeviceCommand, image: LiveImage): void;
  now(): number;
  later(run: () => void, ms: number): () => void;
}

export interface LiveCapture {
  pause(): Promise<void>;
  handedBack(): void;
  after(command: DeviceCommand, result: DeviceResult): void;
}

export function createLiveCapture(options: LiveCaptureOptions): LiveCapture {
  let cancel: (() => void) | null = null;
  let running: Promise<void> | null = null;
  let last = Number.NEGATIVE_INFINITY;
  let outdated = false;

  const shoot = async (command: DeviceCommand) => {
    last = options.now();
    const image = await options
      .shoot(command)
      .catch((): LiveImage => ({ ok: false, reason: "unavailable" }));
    options.emit(command, image);
    running = null;
  };

  return {
    async pause() {
      cancel?.();
      cancel = null;
      await running;
    },
    handedBack() {
      outdated = true;
    },
    after(command, result) {
      const shows = CAPTURED.has(command.kind) || (outdated && READS.has(command.kind));
      if (result.status !== "done" || !shows) return;
      outdated = false;
      cancel?.();
      cancel = options.later(
        () => {
          cancel = null;
          running = shoot(command);
        },
        Math.max(0, last + CAPTURE_INTERVAL_MS - options.now()),
      );
    },
  };
}
