import { describe, expect, test } from "bun:test";
import { matchHotkey, parseHotkey } from "@ui/hooks/use-hotkeys";

const event = (
  key: string,
  mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {},
) => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("hotkeys", () => {
  test("parses modifiers and normalizes esc", () => {
    expect(parseHotkey("mod+shift+K")).toEqual({ key: "k", mod: true, alt: false, shift: true });
    expect(parseHotkey("esc").key).toBe("escape");
  });

  test("mod matches Cmd and Ctrl, a missing modifier never matches", () => {
    expect(matchHotkey("mod+k", event("k", { metaKey: true }))).toBe(true);
    expect(matchHotkey("mod+k", event("K", { ctrlKey: true }))).toBe(true);
    expect(matchHotkey("mod+k", event("k"))).toBe(false);
    expect(matchHotkey("k", event("k", { metaKey: true }))).toBe(false);
    expect(matchHotkey("escape", event("Escape"))).toBe(true);
    expect(matchHotkey("?", event("?", { shiftKey: true }))).toBe(true);
  });
});
