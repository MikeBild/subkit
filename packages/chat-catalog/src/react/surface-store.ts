import type { JsonValue } from "../protocol/json-pointer.ts";
import type { AgentMessage, RendererError } from "../protocol/schema.ts";
import {
  applyA2uiMessage,
  EMPTY_RENDERER_STATE,
  type RendererEffect,
  type RendererState,
  writeDataModel,
} from "../protocol/surface.ts";

export interface SurfaceStore {
  readonly getSnapshot: () => RendererState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly dispatch: (message: AgentMessage) => void;
  readonly write: (surfaceId: string, path: string, value: JsonValue | null) => void;
}

export interface SurfaceStoreOptions {
  readonly onError?: (error: RendererError) => void;
  readonly onEffect?: (effect: RendererEffect) => void;
}

export function createSurfaceStore(
  messages: readonly AgentMessage[] = [],
  options: SurfaceStoreOptions = {},
): SurfaceStore {
  let state: RendererState = EMPTY_RENDERER_STATE;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const apply = (message: AgentMessage) => {
    const result = applyA2uiMessage(state, message);
    state = result.state;
    if (result.ok) for (const effect of result.effects) options.onEffect?.(effect);
    else options.onError?.(result.error);
  };
  for (const message of messages) apply(message);
  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch: (message) => {
      apply(message);
      notify();
    },
    write: (surfaceId, path, value) => {
      const surface = state.surfaces[surfaceId];
      if (!surface) return;
      const next = writeDataModel(surface, path, value);
      if (!next) return;
      state = { ...state, surfaces: { ...state.surfaces, [surfaceId]: next } };
      notify();
    },
  };
}
