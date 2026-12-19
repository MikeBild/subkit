import type { TakeoverInput } from "@shared/device/takeover.ts";
import { useEffect, useRef, useState } from "react";
import { handBackTakeover, webTakeoverPort } from "../api/takeover";
import { openWebTakeover, type TakeoverPhase, type WebTakeover } from "../model/web-takeover";
import type { TakeoverImage } from "../ui/takeover-view";

export interface WebTakeoverState {
  phase: TakeoverPhase;
  image: TakeoverImage | null;
  onInput: (input: TakeoverInput) => void;
  onReconnect: () => void;
  onHandBack: () => void;
}

export function useWebTakeover(conversationId: string | null): WebTakeoverState | null {
  const [phase, setPhase] = useState<TakeoverPhase>("connecting");
  const [image, setImage] = useState<TakeoverImage | null>(null);
  const [attempt, setAttempt] = useState({ conversationId, number: 0 });
  const takeover = useRef<WebTakeover | null>(null);
  useEffect(() => {
    const { number } = attempt;
    if (conversationId === null || number < 0) return;
    let shown: string | null = null;
    let current = true;
    const opened = openWebTakeover(webTakeoverPort(conversationId), {
      phase: (next) => {
        if (current) setPhase(next);
      },
      frame: (frame) => {
        if (!current) return;
        const src = URL.createObjectURL(new Blob([frame.jpeg.slice()], { type: "image/jpeg" }));
        setImage({ src, width: frame.width, height: frame.height, url: frame.url });
        if (shown) URL.revokeObjectURL(shown);
        shown = src;
      },
    });
    takeover.current = opened;
    return () => {
      current = false;
      opened.close();
      takeover.current = null;
      setImage(null);
      setPhase("connecting");
      if (shown) URL.revokeObjectURL(shown);
    };
  }, [conversationId, attempt]);
  if (conversationId === null) return null;
  return {
    phase,
    image: phase === "live" ? image : null,
    onInput: (input) => takeover.current?.input(input),
    onReconnect: () => setAttempt((known) => ({ conversationId, number: known.number + 1 })),
    onHandBack: () => void handBackTakeover(conversationId).catch(() => setPhase("lost")),
  };
}
