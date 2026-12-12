import { ConfigLoaderError } from "./errors.ts";
import type { Config } from "./schema.ts";

export const PROCESS_BINDING_PATHS = [
  "database.url",
  "storage.backend",
  "storage.filesystem.root",
  "deployment.mode",
] as const;

const REMEDIES: Record<(typeof PROCESS_BINDING_PATHS)[number], string> = {
  "database.url": "rotate DATABASE_URL and restart replicas instead",
  "storage.backend": "set OBJECT_STORAGE_BACKEND and OBJECT_STORAGE_ROOT and restart instead",
  "storage.filesystem.root":
    "set OBJECT_STORAGE_BACKEND and OBJECT_STORAGE_ROOT and restart instead",
  "deployment.mode": "set SUBKIT_DEPLOYMENT_MODE and restart instead",
};

export const DEVICE_PROFILE_ENV = "SUBKIT_DEVICE_PROFILE";

export const DEVICE_PROFILES = ["standard", "light"] as const;
export type DeviceProfile = (typeof DEVICE_PROFILES)[number];

export const LOCAL_DEVICE_PROFILES = {
  standard: { pool_max: 6, queue_concurrency: 2 },
  light: { pool_max: 4, queue_concurrency: 2 },
} as const satisfies Record<DeviceProfile, { pool_max: number; queue_concurrency: number }>;

export const LOCAL_DEVICE_PROFILE = LOCAL_DEVICE_PROFILES.standard;

let activeDeviceProfile: DeviceProfile = "standard";

export function deviceProfileFromEnv(env: Record<string, string | undefined>): DeviceProfile {
  const raw = env[DEVICE_PROFILE_ENV]?.trim().toLowerCase();
  if (!raw) return "standard";
  if (!(DEVICE_PROFILES as readonly string[]).includes(raw))
    throw new ConfigLoaderError(
      `${DEVICE_PROFILE_ENV} must be standard or light; got "${env[DEVICE_PROFILE_ENV]}"`,
    );
  return raw as DeviceProfile;
}

export function setDeviceProfile(profile: DeviceProfile): void {
  activeDeviceProfile = profile;
}

export function deviceProfile(): DeviceProfile {
  return activeDeviceProfile;
}

export function isProcessBindingPath(path: string): boolean {
  return (PROCESS_BINDING_PATHS as readonly string[]).includes(path);
}

export function processBindingRefusal(path: string): string | null {
  if (!isProcessBindingPath(path)) return null;
  return `${path} is a bootstrap-only process binding; ${REMEDIES[path as keyof typeof REMEDIES]}`;
}

export function applyLocalWorkspaceProfile(
  config: Config,
  profile: DeviceProfile = activeDeviceProfile,
): void {
  if (config.deployment.mode !== "local_workspace") return;
  const limits = LOCAL_DEVICE_PROFILES[profile];
  config.database.pool_max = Math.min(config.database.pool_max, limits.pool_max);
  config.queue.concurrency = Math.min(config.queue.concurrency, limits.queue_concurrency);
}

export function bindProcessBindings(target: Config, process: Config): void {
  target.database.url = process.database.url;
  target.storage.backend = process.storage.backend;
  target.storage.filesystem = {
    ...target.storage.filesystem,
    root: process.storage.filesystem.root,
  };
  target.deployment.mode = process.deployment.mode;
  applyLocalWorkspaceProfile(target);
}
