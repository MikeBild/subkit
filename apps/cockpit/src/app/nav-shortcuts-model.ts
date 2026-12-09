export const NAV_SHORTCUT_COUNT = 4;

export interface ShortcutKey {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export function navShortcutIndex(event: ShortcutKey, mac: boolean): number | null {
  const command = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!command || event.altKey || event.shiftKey) return null;
  return digitIndex(event.key);
}

function digitIndex(key: string): number | null {
  if (!/^[1-9]$/.test(key)) return null;
  const index = Number(key) - 1;
  return index < NAV_SHORTCUT_COUNT ? index : null;
}

export function plainShortcutIndex(event: ShortcutKey, editing: boolean): number | null {
  if (editing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null;
  return digitIndex(event.key);
}

export function navShortcutTarget(input: {
  event: ShortcutKey;
  mac: boolean;
  appWindow: boolean;
  editing: boolean;
  paths: readonly string[];
}): string | null {
  const index =
    plainShortcutIndex(input.event, input.editing) ??
    (input.appWindow ? navShortcutIndex(input.event, input.mac) : null);
  return index === null ? null : (input.paths[index] ?? null);
}

export function navShortcutLabel(index: number): string | null {
  if (index < 0 || index >= NAV_SHORTCUT_COUNT) return null;
  return String(index + 1);
}

export function navShortcutAria(index: number): string | null {
  if (index < 0 || index >= NAV_SHORTCUT_COUNT) return null;
  return `${index + 1} Meta+${index + 1} Control+${index + 1}`;
}

export function paletteShortcut(event: ShortcutKey, mac: boolean): boolean {
  const command = mac ? event.metaKey : event.ctrlKey;
  return command && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k";
}
