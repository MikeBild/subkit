import { useMemo } from "react";
import type { ActionMessage, AgentMessage, RendererError } from "../protocol/schema.ts";
import { A2uiSurface, type RendererDataModel } from "./A2uiSurface.tsx";
import { createSurfaceStore } from "./surface-store.ts";

export interface SurfacePlayerProps {
  readonly messages: readonly AgentMessage[];
  readonly surfaceId: string;
  readonly step?: number;
  readonly onAction: (action: ActionMessage, dataModel?: RendererDataModel) => void;
  readonly onError?: (error: RendererError) => void;
}

export function SurfacePlayer({
  messages,
  surfaceId,
  step,
  onAction,
  onError,
}: SurfacePlayerProps) {
  const store = useMemo(
    () =>
      createSurfaceStore(
        step === undefined ? messages : messages.slice(0, step),
        onError ? { onError } : {},
      ),
    [messages, step, onError],
  );
  return (
    <div className="max-w-xl">
      <A2uiSurface
        store={store}
        surfaceId={surfaceId}
        onAction={onAction}
        {...(onError ? { onError } : {})}
      />
    </div>
  );
}
