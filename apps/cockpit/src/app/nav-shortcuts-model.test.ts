import { describe, expect, test } from "bun:test";
import {
  navShortcutAria,
  navShortcutIndex,
  navShortcutLabel,
  navShortcutTarget,
  paletteShortcut,
  plainShortcutIndex,
} from "./nav-shortcuts-model";

const key = (
  k: string,
  extra: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {},
) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...extra,
});

const PATHS = ["/chat", "/intake", "/workflows", "/tasks"];

describe("navShortcutTarget", () => {
  test("1 to 4 open Chat, Eingang, Workflows and Agenten outside a text field", () => {
    for (let n = 1; n <= 4; n += 1)
      expect(
        navShortcutTarget({
          event: key(String(n)),
          mac: true,
          appWindow: false,
          editing: false,
          paths: PATHS,
        }),
      ).toBe(PATHS[n - 1] ?? null);
  });

  test("typing a digit into a field stays a digit", () => {
    expect(
      navShortcutTarget({
        event: key("1"),
        mac: true,
        appWindow: true,
        editing: true,
        paths: PATHS,
      }),
    ).toBeNull();
  });

  test("⌘1 to ⌘4 also work inside the app window, a browser tab keeps them", () => {
    const at = (appWindow: boolean) =>
      navShortcutTarget({
        event: key("2", { metaKey: true }),
        mac: true,
        appWindow,
        editing: true,
        paths: PATHS,
      });
    expect(at(true)).toBe("/intake");
    expect(at(false)).toBeNull();
  });

  test("5 and above and a missing entry do nothing", () => {
    expect(plainShortcutIndex(key("5"), false)).toBeNull();
    expect(
      navShortcutTarget({
        event: key("4"),
        mac: true,
        appWindow: false,
        editing: false,
        paths: ["/chat"],
      }),
    ).toBeNull();
  });
});

describe("navShortcutIndex", () => {
  test("uses ⌘ on a Mac and Ctrl elsewhere", () => {
    expect(navShortcutIndex(key("2", { metaKey: true }), true)).toBe(1);
    expect(navShortcutIndex(key("2", { ctrlKey: true }), true)).toBeNull();
    expect(navShortcutIndex(key("2", { ctrlKey: true }), false)).toBe(1);
    expect(navShortcutIndex(key("2", { metaKey: true }), false)).toBeNull();
  });

  test("leaves other keys and shifted or alt combinations alone", () => {
    for (const k of ["b", "j", ",", "0"])
      expect(navShortcutIndex(key(k, { metaKey: true }), true)).toBeNull();
    expect(navShortcutIndex(key("1", { metaKey: true, shiftKey: true }), true)).toBeNull();
    expect(plainShortcutIndex(key("1", { altKey: true }), false)).toBeNull();
  });
});

describe("labels and the palette key", () => {
  test("names the shortcut for the four rail entries only", () => {
    expect(navShortcutLabel(0)).toBe("1");
    expect(navShortcutLabel(4)).toBeNull();
    expect(navShortcutAria(2)).toBe("3 Meta+3 Control+3");
    expect(navShortcutAria(4)).toBeNull();
  });

  test("⌘K on a Mac and Ctrl+K elsewhere open the palette", () => {
    expect(paletteShortcut(key("k", { metaKey: true }), true)).toBe(true);
    expect(paletteShortcut(key("K", { ctrlKey: true }), false)).toBe(true);
    expect(paletteShortcut(key("k", { ctrlKey: true }), true)).toBe(false);
    expect(paletteShortcut(key("k"), false)).toBe(false);
  });
});
