import type { DeviceRefusal, DeviceResult } from "@shared/device/protocol.ts";

const DETAILS: Partial<Record<DeviceRefusal, string>> = {
  outside_allowance: "This app is not allowed on this device. Nothing was sent.",
  outside_boundary: "This app is outside the approved boundary. Nothing was sent.",
  credential_field: "SubKit never acts on password fields. Nothing was sent.",
  blocked_app: "This app is blocked for SubKit. Nothing was sent.",
  blocked_shortcut: "This shortcut is blocked for SubKit. Nothing was sent.",
  secure_focus: "A password field has focus. Nothing was sent.",
  stale: "The window changed since SubKit read it. Nothing was sent.",
  owner_active: "You are using the device right now. Nothing was sent.",
  stopped: "Stopped. Later steps won't run.",
  deadline_passed: "The command started too late and did not run.",
  permission_missing: "A permission is missing on this device. Nothing was sent.",
};

export function refused(code: DeviceRefusal): DeviceResult {
  return {
    status: "refused",
    code,
    detail: DETAILS[code] ?? "Refused on this device. Nothing was sent.",
  };
}

export function failed(code: string, detail: string): DeviceResult {
  return { status: "failed", code, detail };
}

export const APP_ASKED_DETAIL =
  "This app is not allowed on this device yet. SubKit Desktop asked the person to allow it. Retry this step once they have. Nothing was sent.";

export const APP_DENIED_DETAIL =
  "The person did not allow this app. Do not ask for it again; go on without it. Nothing was sent.";

export function refusedWith(code: DeviceRefusal, detail: string): DeviceResult {
  return { status: "refused", code, detail };
}

export const WINDOW_NOT_READABLE_DETAIL =
  "This window cannot be read: the app does not show it to Accessibility. Pick another window of the app from the window list. Nothing was sent.";
