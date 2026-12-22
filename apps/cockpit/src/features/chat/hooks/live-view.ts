import type { TakeoverInput } from "@shared/device/takeover.ts";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type DeviceCall,
  desktopLiveBridgeOf,
  type LiveSession,
  liveFromCalls,
  type RunningCall,
  shouldOpenLive,
} from "../model/live-view";
import type { TakeoverPhase } from "../model/web-takeover";
import type { TakeoverImage } from "../ui/takeover-view";
import { useWebTakeover } from "./web-takeover";

export interface LiveViewState {
  live: LiveSession | null;
  imageUrl: string | null;
  local: boolean;
  stop: () => void;
  handBack: (() => void) | null;
  takeover: {
    phase: TakeoverPhase;
    image: TakeoverImage | null;
    onInput: (input: TakeoverInput) => void;
    onReconnect: () => void;
  } | null;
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

function useTakeoverImage(
  bridge: ReturnType<typeof desktopLiveBridgeOf>,
  sessionId: string | null,
): TakeoverImage | null {
  const [image, setImage] = useState<TakeoverImage | null>(null);
  useEffect(() => {
    if (!bridge || sessionId === null) return;
    let shown: string | null = null;
    const off = bridge.onFrame((session, frame) => {
      if (session !== sessionId) return;
      const src = URL.createObjectURL(new Blob([frame.jpeg.slice()], { type: "image/jpeg" }));
      setImage({ src, width: frame.width, height: frame.height, url: frame.url });
      if (shown) URL.revokeObjectURL(shown);
      shown = src;
    });
    return () => {
      off();
      setImage(null);
      if (shown) URL.revokeObjectURL(shown);
    };
  }, [bridge, sessionId]);
  return image;
}

export function useLiveView(input: {
  conversationId: string | null;
  taskRunId: string | null;
  calls: readonly DeviceCall[];
  running: readonly RunningCall[];
  busy: boolean;
  stopTurn: () => void;
}): LiveViewState {
  const { conversationId, taskRunId, calls, running, busy, stopTurn } = input;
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
  const remote =
    own === null && fromCalls?.status === "handover" && fromCalls.capability === "browser"
      ? conversationId
      : null;
  const web = useWebTakeover(remote);
  const controlled = own?.status === "handover" && own.capability === "browser" ? own : null;
  const takeoverImage = useTakeoverImage(bridge, controlled?.sessionId ?? null);
  return {
    takeover:
      controlled && bridge
        ? {
            phase: "live",
            onReconnect: () => undefined,
            image: takeoverImage,
            onInput: (value) =>
              void bridge.input(controlled.sessionId, value).catch(() => undefined),
          }
        : web,
    live: shown,
    imageUrl: own ? imageUrl : null,
    local: own !== null,
    stop: () => {
      if (own && bridge) void bridge.stop(own.sessionId).catch(() => undefined);
      if (busy) stopTurn();
    },
    handBack:
      own && bridge
        ? () => void bridge.handBack(own.sessionId).catch(() => undefined)
        : (web?.onHandBack ?? null),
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
