import { useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useRef } from "react";
import { runsInstalled } from "@/features/pwa";
import { desktopStatusBridgeOf } from "./desktop-status-model";
import { absolute } from "./links";
import { navShortcutTarget, paletteShortcut } from "./nav-shortcuts-model";

export interface NavShortcutWindow {
  appWindow: boolean;
  mac: boolean;
}

function readWindow(): NavShortcutWindow {
  if (typeof window === "undefined") return { appWindow: false, mac: false };
  const desktop =
    desktopStatusBridgeOf((window as unknown as { subkitDesktop?: unknown }).subkitDesktop) !==
    null;
  const platform =
    (navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    "";
  return { appWindow: desktop || runsInstalled(), mac: /mac/i.test(platform) };
}

function editing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function useNavShortcuts(
  paths: readonly string[],
  onPalette: () => void,
): NavShortcutWindow {
  const router = useRouter();
  const shell = useMemo(readWindow, []);
  const current = useRef({ paths, onPalette });
  current.current = { paths, onPalette };
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.isComposing) return;
      if (paletteShortcut(event, shell.mac)) {
        event.preventDefault();
        current.current.onPalette();
        return;
      }
      const target = navShortcutTarget({
        event,
        mac: shell.mac,
        appWindow: shell.appWindow,
        editing: editing(event.target),
        paths: current.current.paths,
      });
      if (!target) return;
      event.preventDefault();
      router.history.push(absolute(target));
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [router, shell]);
  return shell;
}
