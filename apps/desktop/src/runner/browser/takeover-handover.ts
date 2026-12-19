import type { DeviceCommand } from "@shared/device/protocol.ts";
import type { TakeoverFrame } from "@shared/device/takeover.ts";
import type { DeviceAdapter } from "../adapter.ts";
import type { Takeover } from "./takeover.ts";

export interface TakeoverEvents {
  frame(frame: TakeoverFrame): void;
  lost(): void;
}

export interface TakeoverHandoverOptions {
  readonly handover: DeviceAdapter;
  pause(): Promise<void>;
  takeover(partition: string | undefined, events: TakeoverEvents): Takeover;
  opened(commandId: string, takeover: Takeover): void;
  closed(commandId: string): void;
  frame(commandId: string, frame: TakeoverFrame): void;
  unavailable(command: DeviceCommand): void;
  handedBack(partition: string | undefined): Promise<void>;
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
      const takeover = options.takeover(partitionOf(command), {
        frame: (frame) => options.frame(command.command_id, frame),
        lost: () => options.unavailable(command),
      });
      options.opened(command.command_id, takeover);
      const given = options.handover.execute(command, signal);
      const started = takeover
        .start()
        .catch(() => false)
        .then((ok) => {
          if (!ok && !signal.aborted) options.unavailable(command);
        });
      try {
        const result = await given;
        if (result.status === "done") await options.handedBack(partitionOf(command));
        return result;
      } finally {
        options.closed(command.command_id);
        await takeover.end().catch(() => undefined);
        await started;
      }
    },
  };
}
