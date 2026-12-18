import { describe, expect, test } from "bun:test";
import { shouldInstallBrowser } from "./browser-runtime.ts";

describe("shouldInstallBrowser", () => {
  test("installs as soon as personal use is on, even with no allowed site", () => {
    expect(shouldInstallBrowser({ personal_enabled: true, sites: 0, state: "missing" })).toBe(true);
  });

  test("still installs for an allowed site when personal use is off", () => {
    expect(shouldInstallBrowser({ personal_enabled: false, sites: 1, state: "missing" })).toBe(
      true,
    );
  });

  test("does not install without personal use and without sites", () => {
    expect(shouldInstallBrowser({ personal_enabled: false, sites: 0, state: "missing" })).toBe(
      false,
    );
  });

  test("does not install again or on an unsupported platform", () => {
    expect(shouldInstallBrowser({ personal_enabled: true, sites: 0, state: "ready" })).toBe(false);
    expect(shouldInstallBrowser({ personal_enabled: true, sites: 0, state: "unsupported" })).toBe(
      false,
    );
  });
});
