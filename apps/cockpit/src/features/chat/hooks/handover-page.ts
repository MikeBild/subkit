import type { TakeoverInput } from "@shared/device/takeover.ts";
import { createContext, useEffect, useRef, useState } from "react";
import { closeTakeoverPage, openTakeoverPage } from "../api/takeover";
import type { ChatChoice } from "../model/choice";
import {
  type HandoverPageState,
  handoverPageAfterEnd,
  handoverPageProblem,
  LOCAL_PAGE_WAIT_MS,
} from "../model/handover-page";
import type { DesktopLiveBridge, LiveSession } from "../model/live-view";
import type { TakeoverPhase } from "../model/web-takeover";
import type { TakeoverImage } from "../ui/takeover-view";
import { useTakeoverImage } from "./takeover-image";
import { useWebTakeover } from "./web-takeover";

export interface HandoverPage {
  state: HandoverPageState;
  takeover: {
    phase: TakeoverPhase;
    image: TakeoverImage | null;
    onInput: (input: TakeoverInput) => void;
    onReconnect: () => void;
  } | null;
  open: () => void;
  close: () => void;
}

export const HandoverPageContext = createContext<HandoverPage | null>(null);

type Source = "deciding" | "device" | "web";

export function useHandoverPage(input: {
  conversationId: string | null;
  waiting: ChatChoice | null;
  bridge: DesktopLiveBridge | null;
  own: LiveSession | null;
}): HandoverPage | null {
  const { conversationId, bridge, own } = input;
  const card = input.waiting?.handover?.capability === "browser" ? input.waiting.id : null;
  const [state, setState] = useState<HandoverPageState>("closed");
  const [source, setSource] = useState<Source>("deciding");
  const seen = useRef(false);
  const opening = useRef(0);
  const local = own?.status === "handover" && own.capability === "browser" ? own.sessionId : null;
  const open = state === "open";

  useEffect(() => {
    if (card === null || conversationId === null) return;
    const attempts = opening;
    return () => {
      attempts.current += 1;
      setState((known) => {
        if (known === "open" || known === "opening")
          void closeTakeoverPage(conversationId).catch(() => undefined);
        return "closed";
      });
    };
  }, [card, conversationId]);

  useEffect(() => {
    if (!open || source !== "deciding") return;
    if (local !== null) {
      setSource("device");
      return;
    }
    if (bridge === null) {
      setSource("web");
      return;
    }
    const timer = setTimeout(() => setSource("web"), LOCAL_PAGE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [open, source, local, bridge]);

  const web = useWebTakeover(open && source === "web" ? conversationId : null);
  const image = useTakeoverImage(bridge, open && source === "device" ? local : null);
  const shownImage = source === "device" ? image : (web?.image ?? null);
  useEffect(() => {
    if (shownImage) seen.current = true;
  }, [shownImage]);

  const ended =
    open &&
    ((source === "device" && local === null) || (source === "web" && web?.phase === "ended"));
  useEffect(() => {
    if (ended) setState(handoverPageAfterEnd(seen.current));
  }, [ended]);

  if (card === null || conversationId === null) return null;
  const start = () => {
    const attempt = ++opening.current;
    seen.current = false;
    setSource("deciding");
    setState("opening");
    openTakeoverPage(conversationId).then(
      () => {
        if (opening.current === attempt) setState("open");
      },
      (error: unknown) => {
        if (opening.current === attempt) setState(handoverPageProblem(error));
      },
    );
  };
  return {
    state,
    open: start,
    close: () => {
      opening.current += 1;
      setState("closed");
      void closeTakeoverPage(conversationId).catch(() => undefined);
    },
    takeover: !open
      ? null
      : source === "device" && bridge
        ? {
            phase: "live",
            image,
            onReconnect: start,
            onInput: (value) => {
              if (local !== null) void bridge.input(local, value).catch(() => undefined);
            },
          }
        : {
            phase: web?.phase ?? "connecting",
            image: web?.image ?? null,
            onReconnect: start,
            onInput: (value) => web?.onInput(value),
          },
  };
}
