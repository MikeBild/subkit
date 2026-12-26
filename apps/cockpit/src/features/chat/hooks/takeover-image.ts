import { useEffect, useState } from "react";
import type { DesktopLiveBridge } from "../model/live-view";
import type { TakeoverImage } from "../ui/takeover-view";

export function useTakeoverImage(
  bridge: DesktopLiveBridge | null,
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
