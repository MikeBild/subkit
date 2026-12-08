import { totalmem } from "node:os";
import { type DeviceMemory, deviceMemory } from "../shared/local/memory-profile.ts";
import { appLog } from "./app-log.ts";

export interface DeviceMemorySource {
  current(): DeviceMemory;
}

export function createDeviceMemorySource(
  totalBytes: () => number = totalmem,
  log: (memory: DeviceMemory) => void = (memory) =>
    appLog.info("local.memory_profile", {
      profile: memory.profile,
      total_bytes: memory.total_bytes,
    }),
): DeviceMemorySource {
  let chosen: DeviceMemory | null = null;
  return {
    current() {
      if (chosen) return chosen;
      chosen = deviceMemory(totalBytes());
      log(chosen);
      return chosen;
    },
  };
}

export const deviceMemorySource = createDeviceMemorySource();
