import type { DeviceCommand } from "@shared/device/protocol.ts";
import type { TakeoverFrame } from "@shared/device/takeover.ts";
import type { DeviceAdapter } from "../adapter.ts";
import type { FieldValue } from "./private-values.ts";
import type { Takeover } from "./takeover.ts";
import { createTypedText } from "./typed-text.ts";

export class NoImageError extends Error {
  override readonly name = "NoImageError";
}

export interface TakeoverEvents {
  frame(frame: TakeoverFrame): void;
  lost(): void;
}

export interface TakeoverHandoverOptions {
  readonly handover: DeviceAdapter;
  pause(): Promise<void>;
  allowSitesOf(command: DeviceCommand): void;
  takeover(partition: string | undefined, events: TakeoverEvents): Takeover;
  opened(commandId: string, takeover: Takeover): void;
  closed(commandId: string): void;
  frame(commandId: string, frame: TakeoverFrame): void;
  unavailable(command: DeviceCommand): void;
  endUnavailable(commandId: string): void;
  handedBack(partition: string | undefined, typed: readonly FieldValue[]): Promise<void>;
}

function partitionOf(command: DeviceCommand): string | undefined {
  const { partition } = Object(command.args) as { partition?: unknown };
  return typeof partition === "string" ? partition : undefined;
}

export function withTakeover(options: TakeoverHandoverOptions): DeviceAdapter {
  return {
    ...options.handover,
    async execute(command, signal) {
      if (command.kind !== "browser.handover") return options.handover.execute(command, signal);
      await options.pause();
      options.allowSitesOf(command);
      let ended = false;
      const unavailable = () => {
        if (ended || signal.aborted) return;
        ended = true;
        options.unavailable(command);
        options.endUnavailable(command.command_id);
      };
      const takeover = options.takeover(partitionOf(command), {
        frame: (frame) => options.frame(command.command_id, frame),
        lost: unavailable,
      });
      const typed = createTypedText(takeover.focusedField);
      options.opened(command.command_id, {
        ...takeover,
        input(input) {
          const answer = takeover.input(input);
          if (answer === "sent") typed.note(input);
          return answer;
        },
      });
      const given = options.handover.execute(command, signal);
      const started = takeover
        .start()
        .catch(() => false)
        .then((ok) => {
          if (!ok) unavailable();
        });
      try {
        return await given;
      } finally {
        ended = true;
        options.closed(command.command_id);
        await options.handedBack(partitionOf(command), typed.values());
        await takeover.end().catch(() => undefined);
        await started;
      }
    },
  };
}
