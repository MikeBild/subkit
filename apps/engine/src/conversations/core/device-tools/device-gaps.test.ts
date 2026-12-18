import { describe, expect, test } from "bun:test";
import { type DeviceFacts, deviceGapNote, deviceGaps } from "./palette.ts";

const mac = (over: Partial<DeviceFacts> = {}): DeviceFacts => ({
  device_id: "d1",
  owner_user_id: "u1",
  label: "M314-2.local",
  online: true,
  personal: ["files", "browser", "computer"],
  os: "darwin",
  permissions: { accessibility: true, screen: true },
  ...over,
});

describe("deviceGaps", () => {
  test("names nothing without a device, and nothing when browser and computer are ready", () => {
    expect(deviceGaps([])).toEqual([]);
    expect(deviceGaps([mac()])).toEqual([]);
  });

  test("names an offline device", () => {
    expect(deviceGaps([mac({ online: false })])).toEqual(["device_offline"]);
  });

  test("names personal use that is off", () => {
    expect(deviceGaps([mac({ personal: [] })])).toEqual(["personal_off"]);
  });

  test("names a browser that is not ready and missing macOS permissions", () => {
    expect(
      deviceGaps([
        mac({ personal: ["files"], permissions: { accessibility: true, screen: false } }),
      ]),
    ).toEqual(["browser_not_ready", "computer_permissions"]);
  });

  test("does not blame permissions or a missing browser on a device that is not a Mac", () => {
    expect(deviceGaps([mac({ personal: ["files"], os: "win32", permissions: null })])).toEqual([]);
  });
});

describe("deviceGapNote", () => {
  test("is empty without a gap", () => {
    expect(deviceGapNote([])).toBeNull();
  });

  test("tells the model the reason and the fix, not just that it is unavailable", () => {
    const note = deviceGapNote(["computer_permissions"]) ?? "";
    expect(note).toContain("DEVICE STATUS");
    expect(note).toContain("Accessibility and Screen Recording");
    expect(note).toContain("do not just say it is unavailable");
  });
});
