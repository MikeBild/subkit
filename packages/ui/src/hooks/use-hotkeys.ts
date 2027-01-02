import { useEffect, useRef } from "react";

export interface HotkeyEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export interface Hotkey {
  key: string;
  mod: boolean;
  alt: boolean;
  shift: boolean;
}

export function parseHotkey(combo: string): Hotkey {
  const parts = combo.toLowerCase().split("+");
  const key = parts.at(-1) ?? "";
  const has = (name: string) => parts.slice(0, -1).includes(name);
  return {
    key: key === "esc" ? "escape" : key,
    mod: has("mod"),
    alt: has("alt"),
    shift: has("shift"),
  };
}

export function matchHotkey(combo: string, event: HotkeyEvent): boolean {
  const hotkey = parseHotkey(combo);
  const mod = event.metaKey || event.ctrlKey;
  if (hotkey.mod !== mod || hotkey.alt !== event.altKey) return false;
  if (hotkey.shift && !event.shiftKey) return false;
  return event.key.toLowerCase() === hotkey.key;
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

const ACTIVATED_BY_ENTER = [
  "a[href]",
  "button",
  "summary",
  ...["button", "link", "menuitem", "option", "tab", "checkbox", "radio", "switch"].map(
    (role) => `[role="${role}"]`,
  ),
].join(",");

export function ownsEnter(combo: string, target: EventTarget | null): boolean {
  if (combo !== "enter") return false;
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  return target.closest(ACTIVATED_BY_ENTER) !== null;
}

export type HotkeyMap = Record<string, (event: KeyboardEvent) => void>;

export function useHotkeys(
  bindings: HotkeyMap,
  {
    enabled = true,
    allowInInput = [],
  }: { enabled?: boolean; allowInInput?: readonly string[] } = {},
): void {
  const latest = useRef(bindings);
  latest.current = bindings;
  const typing = allowInInput.join("|");
  useEffect(() => {
    if (!enabled) return;
    const allowed = typing ? typing.split("|") : [];
    const onKey = (event: KeyboardEvent) => {
      for (const [combo, handler] of Object.entries(latest.current)) {
        if (!matchHotkey(combo, event)) continue;
        if (isTypingTarget(event.target) && !allowed.includes(combo)) continue;
        if (ownsEnter(combo, event.target)) continue;
        event.preventDefault();
        handler(event);
        return;
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled, typing]);
}
