import type { TakeoverInput } from "@shared/device/takeover.ts";
import { useEffect, useRef, useState } from "react";
import { webTakeoverPort } from "../api/takeover";
import { openWebTakeover, type TakeoverPhase, type WebTakeover } from "../model/web-takeover";
import type { TakeoverImage } from "../ui/takeover-view";

export interface WebTakeoverState {
  phase: TakeoverPhase;
  image: TakeoverImage | null;
  onInput: (input: TakeoverInput) => void;
}

export function useWebTakeover(conversationId: string | null): WebTakeoverState | null {
  const [phase, setPhase] = useState<TakeoverPhase>("connecting");
  const [image, setImage] = useState<TakeoverImage | null>(null);
  const takeover = useRef<WebTakeover | null>(null);
  useEffect(() => {
    if (conversationId === null) return;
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
  }, [conversationId]);
  if (conversationId === null) return null;
  return {
    phase,
    image: phase === "live" ? image : null,
    onInput: (input) => takeover.current?.input(input),
  };
}
