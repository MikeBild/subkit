import { useEffect, useMemo, useRef, useState } from "react";
import type { ChatChoice } from "../model/choice";
import {
  type DeviceCall,
  desktopLiveBridgeOf,
  type LiveSession,
  liveFromCalls,
  type RunningCall,
  shouldOpenLive,
} from "../model/live-view";
import { type HandoverPage, useHandoverPage } from "./handover-page";

export interface LiveViewState {
  live: LiveSession | null;
  imageUrl: string | null;
  local: boolean;
  stop: () => void;
  page: HandoverPage | null;
}

function useImageUrl(
  bridge: ReturnType<typeof desktopLiveBridgeOf>,
  version: number | null,
): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    let current = true;
    const show = (next: string | null) => {
      if (shown.current) URL.revokeObjectURL(shown.current);
      shown.current = next;
      setUrl(next);
    };
    if (!bridge || version === null) {
      show(null);
      return;
    }
    bridge
      .image()
      .then((image) => {
        if (current && image)
          show(URL.createObjectURL(new Blob([image.png.slice()], { type: "image/png" })));
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [bridge, version]);
  useEffect(
    () => () => {
      if (shown.current) URL.revokeObjectURL(shown.current);
    },
    [],
  );
  return url;
}

export function useLiveView(input: {
  conversationId: string | null;
  taskRunId: string | null;
  calls: readonly DeviceCall[];
  running: readonly RunningCall[];
  busy: boolean;
  waiting: ChatChoice | null;
  stopTurn: () => void;
}): LiveViewState {
  const { conversationId, taskRunId, calls, running, busy, waiting, stopTurn } = input;
  const [bridge] = useState(() =>
    desktopLiveBridgeOf((window as unknown as { subkitDesktop?: unknown }).subkitDesktop),
  );
  const [desktop, setDesktop] = useState<LiveSession | null>(null);
  useEffect(() => {
    if (!bridge) return;
    let current = true;
    bridge
      .state()
      .then((live) => {
        if (current) setDesktop((known) => known ?? live);
      })
      .catch(() => undefined);
    const off = bridge.onState(setDesktop);
    return () => {
      current = false;
      off();
    };
  }, [bridge]);
  const fromCalls = useMemo(
    () => (conversationId === null ? null : liveFromCalls(conversationId, calls, running, busy)),
    [conversationId, calls, running, busy],
  );
  const own =
    desktop !== null &&
    conversationId !== null &&
    (desktop.sessionId === conversationId || desktop.sessionId === taskRunId)
      ? desktop
      : null;
  const shown = useMemo(
    () => (own && conversationId !== null ? { ...own, sessionId: conversationId } : fromCalls),
    [own, conversationId, fromCalls],
  );
  const imageUrl = useImageUrl(bridge, own?.image?.version ?? null);
  const page = useHandoverPage({ conversationId, waiting, bridge, own });
  return {
    page,
    live: shown,
    imageUrl: own ? imageUrl : null,
    local: own !== null,
    stop: () => {
      if (own && bridge) void bridge.stop(own.sessionId).catch(() => undefined);
      if (busy) stopTurn();
    },
  };
}

export function useLiveReveal(input: {
  live: LiveSession | null;
  conversationId: string | null;
  open: boolean;
  wide: () => boolean;
  reveal: () => void;
}): void {
  const { live, conversationId, open, wide, reveal } = input;
  const seen = useRef<{ opened: string | null; dismissed: string | null }>({
    opened: null,
    dismissed: null,
  });
  useEffect(() => {
    if (open) {
      if (live && live.sessionId === conversationId)
        seen.current = { opened: conversationId, dismissed: null };
      return;
    }
    if (!shouldOpenLive(live, conversationId, seen.current, wide())) return;
    seen.current = { opened: conversationId, dismissed: null };
    reveal();
  }, [live, conversationId, open, wide, reveal]);
}
