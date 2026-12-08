export type MemoryProfile = "standard" | "light";

export const GIB = 1024 ** 3;
export const LIGHT_PROFILE_MAX_BYTES = 8 * GIB;
export const DEVICE_PROFILE_ENV = "SUBKIT_DEVICE_PROFILE";
export const LIGHT_BROWSER_SESSIONS = 1;

export interface DeviceMemory {
  profile: MemoryProfile;
  total_bytes: number;
}

export function memoryProfileFor(totalBytes: number): MemoryProfile {
  return Number.isFinite(totalBytes) && totalBytes > 0 && totalBytes <= LIGHT_PROFILE_MAX_BYTES
    ? "light"
    : "standard";
}

export function deviceMemory(totalBytes: number): DeviceMemory {
  return { profile: memoryProfileFor(totalBytes), total_bytes: totalBytes };
}

export function browserSessionConfig(profile: MemoryProfile): { max_sessions?: number } {
  return profile === "light" ? { max_sessions: LIGHT_BROWSER_SESSIONS } : {};
}

export function memoryLabel(totalBytes: number): string {
  return `${Math.round(totalBytes / GIB)} GB`;
}
