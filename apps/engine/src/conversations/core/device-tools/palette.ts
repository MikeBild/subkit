import type { DeviceCapability } from "@shared/device/protocol.ts";
import { type LocalRunSource, taskRunSource } from "../../../devices/core/run-source.ts";
import type { PersonalBoundary } from "../../instruction-cover/job.ts";
import { DEVICE_TOOL_SPECS, type DeviceToolSpec, isVaultTool } from "./catalog.ts";

export interface DeviceFacts {
  readonly device_id: string;
  readonly owner_user_id: string;
  readonly label: string;
  readonly online: boolean;
  readonly personal: readonly DeviceCapability[];
  readonly os?: string | null;
  readonly permissions?: { readonly accessibility?: boolean; readonly screen?: boolean } | null;
}

export type DeviceGap =
  | "device_offline"
  | "personal_off"
  | "browser_not_ready"
  | "computer_permissions";

export function deviceGaps(devices: readonly DeviceFacts[]): DeviceGap[] {
  if (devices.length === 0) return [];
  const online = devices.filter((device) => device.online);
  if (online.length === 0) return ["device_offline"];
  const personal = online.filter((device) => device.personal.length > 0);
  if (personal.length === 0) return ["personal_off"];
  const gaps: DeviceGap[] = [];
  const macs = personal.filter((device) => device.os === "darwin");
  if (macs.length > 0 && !personal.some((device) => device.personal.includes("browser")))
    gaps.push("browser_not_ready");
  const computerMissing = !personal.some((device) => device.personal.includes("computer"));
  const permissionsMissing = personal.some(
    (device) =>
      device.os === "darwin" &&
      (device.permissions?.accessibility !== true || device.permissions?.screen !== true),
  );
  if (computerMissing && permissionsMissing) gaps.push("computer_permissions");
  return gaps;
}

const GAP_LINES: Readonly<Record<DeviceGap, string>> = {
  device_offline:
    "SubKit Desktop on the person's computer is offline. Ask them to open SubKit Desktop and keep it signed in.",
  personal_off:
    "Personal use is off in SubKit Desktop. Ask them to turn on the switch “Let chat and tasks use this Mac” in SubKit Desktop settings.",
  browser_not_ready:
    "The browser in SubKit Desktop is not ready yet; it installs by itself after personal use is turned on and can take a few minutes. Ask them to wait and try again, and to keep SubKit Desktop open.",
  computer_permissions:
    "SubKit Desktop lacks the macOS permissions Accessibility and Screen Recording, so it cannot use apps. Ask them to allow both for SubKit in System Settings > Privacy & Security.",
};

export function deviceGapNote(gaps: readonly DeviceGap[]): string | null {
  if (gaps.length === 0) return null;
  return [
    "DEVICE STATUS: browser or app control on the person's own computer is not available right now, for these reasons. Name the reason and the one step that fixes it, in the person's language; do not just say it is unavailable, and do not claim to have acted on their computer.",
    ...gaps.map((gap) => `- ${GAP_LINES[gap]}`),
  ].join("\n");
}

export const DEVICE_TOOLS_PAUSED_NOTE =
  "DEVICE STATUS: earlier in this conversation you used the person's own computer, but this turn cannot reach it, because device steps run only while the person writes in the Cockpit or in SubKit Desktop. Say so in the person's language, report what you already found, and ask them to continue there. Do not claim to have acted on their computer.";

export interface TaskTurn {
  readonly owner_id: string;
  readonly started_by: string | null;
  readonly sealed: boolean;
}

export interface TurnFacts {
  readonly person_id: string | null;
  readonly interactive: boolean;
  readonly task: TaskTurn | null;
}

export interface EligibleDevice {
  readonly device_id: string;
  readonly label: string;
  readonly capabilities: readonly DeviceCapability[];
}

export function turnPerson(turn: TurnFacts): string | null {
  if (turn.task !== null) return turn.task.sealed ? null : turn.task.owner_id;
  return turn.interactive ? turn.person_id : null;
}

export function eligibleDevices(
  turn: TurnFacts,
  devices: readonly DeviceFacts[],
): EligibleDevice[] {
  const person = turnPerson(turn);
  return devices
    .filter(
      (device) => device.owner_user_id === person && device.online && device.personal.length > 0,
    )
    .map((device) => ({
      device_id: device.device_id,
      label: device.label,
      capabilities: [...new Set(device.personal)],
    }));
}

export function paletteTools(eligible: readonly EligibleDevice[]): DeviceToolSpec[] {
  const capabilities = new Set(eligible.flatMap((device) => device.capabilities));
  return DEVICE_TOOL_SPECS.filter((tool) => capabilities.has(tool.capability));
}

export const VAULT_CHAT_NOTE =
  "VAULT IN CHAT: never ask for a password, card number, CVV, IBAN or one-time code in the chat. A card number, CVV or code the person types into the chat is withheld from you (`***REDACTED:card***`, `cvv`, `otp`); do not ask again, point them to the vault, the payment approval or a private form.";

export function vaultChatNote(toolNames: Iterable<string>): string | null {
  return [...toolNames].some(isVaultTool) ? VAULT_CHAT_NOTE : null;
}

export type DevicePick =
  | { readonly ok: true; readonly device: EligibleDevice }
  | { readonly ok: false; readonly reason: "no_device" | "choose_device" };

export function pickDevice(
  eligible: readonly EligibleDevice[],
  capability: DeviceCapability,
  requested: string | null,
): DevicePick {
  const able = eligible.filter((device) => device.capabilities.includes(capability));
  if (requested !== null) {
    const named = able.find((device) => device.device_id === requested);
    return named ? { ok: true, device: named } : { ok: false, reason: "no_device" };
  }
  if (able.length === 0) return { ok: false, reason: "no_device" };
  if (able.length > 1) return { ok: false, reason: "choose_device" };
  return { ok: true, device: able[0] as EligibleDevice };
}

export function turnRunSource(turn: TurnFacts, device_owner: string): LocalRunSource {
  if (turn.task === null)
    return {
      trigger: "chat",
      started_by: turn.interactive ? turn.person_id : null,
      schedule_created_by: null,
      device_owner,
    };
  return taskRunSource(turn.task, device_owner);
}

export interface AllowanceFacts {
  readonly kind: "folder" | "site" | "app" | "keep_out";
  readonly display: string;
  readonly entered_by: "person" | "approval";
  readonly keep_out_target: "folder" | "app" | null;
}

export function personalBoundary(rows: readonly AllowanceFacts[]): PersonalBoundary {
  return {
    sites: {
      entered_by_person: rows
        .filter((row) => row.kind === "site" && row.entered_by === "person")
        .map((row) => row.display),
    },
    paths: {
      os: "darwin",
      data_dir: null,
      keep_out: rows
        .filter((row) => row.kind === "keep_out" && row.keep_out_target === "folder")
        .map((row) => row.display),
    },
  };
}
