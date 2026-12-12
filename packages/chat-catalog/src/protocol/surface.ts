import { SUBKIT_CATALOG_ID } from "../catalog/subkit.ts";
import {
  isJsonObject,
  type JsonObject,
  type JsonValue,
  parsePointer,
  setAt,
} from "./json-pointer.ts";
import type { AgentMessage, ComponentEnvelope, FunctionResponse, RendererError } from "./schema.ts";

export interface SurfaceState {
  readonly surfaceId: string;
  readonly catalogId: string;
  readonly sendDataModel: boolean;
  readonly components: Readonly<Record<string, ComponentEnvelope>>;
  readonly dataModel: JsonObject;
}

export interface RendererState {
  readonly surfaces: Readonly<Record<string, SurfaceState>>;
  readonly order: readonly string[];
}

export type RendererEffect =
  | {
      readonly kind: "callRendererFunction";
      readonly surfaceId: string | undefined;
      readonly functionCallId: string;
      readonly call: string;
      readonly catalogId: string;
      readonly args: Readonly<Record<string, unknown>>;
    }
  | { readonly kind: "agentFunctionResponse"; readonly response: FunctionResponse };

export type ApplyResult =
  | {
      readonly ok: true;
      readonly state: RendererState;
      readonly effects: readonly RendererEffect[];
    }
  | { readonly ok: false; readonly state: RendererState; readonly error: RendererError };

export const EMPTY_RENDERER_STATE: RendererState = { surfaces: {}, order: [] };

const fail = (
  state: RendererState,
  surfaceId: string,
  code: string,
  message: string,
): ApplyResult => ({
  ok: false,
  state,
  error: { code, message, surfaceId },
});

const done = (state: RendererState, effects: readonly RendererEffect[] = []): ApplyResult => ({
  ok: true,
  state,
  effects,
});

function upsertComponents(
  current: Readonly<Record<string, ComponentEnvelope>>,
  components: readonly ComponentEnvelope[],
): Record<string, ComponentEnvelope> {
  const next = { ...current };
  for (const component of components) next[component.id] = component;
  return next;
}

function withSurface(state: RendererState, surface: SurfaceState): RendererState {
  return { ...state, surfaces: { ...state.surfaces, [surface.surfaceId]: surface } };
}

export function writeDataModel(
  surface: SurfaceState,
  path: string | undefined,
  value: JsonValue | null,
): SurfaceState | null {
  const tokens = parsePointer(path ?? "/");
  if (tokens === null) return null;
  return { ...surface, dataModel: setAt(surface.dataModel, tokens, value) };
}

export function applyA2uiMessage(state: RendererState, message: AgentMessage): ApplyResult {
  if ("createSurface" in message) {
    const { surfaceId, catalogId, sendDataModel, components, dataModel } = message.createSurface;
    if (state.surfaces[surfaceId])
      return fail(state, surfaceId, "SURFACE_EXISTS", `surface ${surfaceId} already exists`);
    const surface: SurfaceState = {
      surfaceId,
      catalogId: catalogId ?? SUBKIT_CATALOG_ID,
      sendDataModel: sendDataModel ?? false,
      components: upsertComponents({}, components ?? []),
      dataModel: isJsonObject(dataModel) ? dataModel : {},
    };
    return done({
      surfaces: { ...state.surfaces, [surfaceId]: surface },
      order: [...state.order, surfaceId],
    });
  }
  if ("updateComponents" in message) {
    const { surfaceId, components } = message.updateComponents;
    const surface = state.surfaces[surfaceId];
    if (!surface) return fail(state, surfaceId, "SURFACE_NOT_FOUND", `no surface ${surfaceId}`);
    return done(
      withSurface(state, {
        ...surface,
        components: upsertComponents(surface.components, components),
      }),
    );
  }
  if ("updateDataModel" in message) {
    const { surfaceId, path, value } = message.updateDataModel;
    const surface = state.surfaces[surfaceId];
    if (!surface) return fail(state, surfaceId, "SURFACE_NOT_FOUND", `no surface ${surfaceId}`);
    const next = writeDataModel(surface, path, value);
    if (!next) return fail(state, surfaceId, "INVALID_PATH", `invalid JSON Pointer ${path ?? ""}`);
    return done(withSurface(state, next));
  }
  if ("deleteSurface" in message) {
    const { surfaceId } = message.deleteSurface;
    if (!state.surfaces[surfaceId])
      return fail(state, surfaceId, "SURFACE_NOT_FOUND", `no surface ${surfaceId}`);
    const { [surfaceId]: _removed, ...rest } = state.surfaces;
    return done({ surfaces: rest, order: state.order.filter((id) => id !== surfaceId) });
  }
  if ("callRendererFunction" in message) {
    const { surfaceId, functionCallId, callFunction } = message.callRendererFunction;
    return done(state, [
      {
        kind: "callRendererFunction",
        surfaceId,
        functionCallId,
        call: callFunction["@call"],
        catalogId: callFunction.catalogId,
        args: callFunction.args ?? {},
      },
    ]);
  }
  return done(state, [{ kind: "agentFunctionResponse", response: message.agentFunctionResponse }]);
}

export function applyA2uiMessages(
  state: RendererState,
  messages: readonly AgentMessage[],
): { state: RendererState; errors: RendererError[]; effects: RendererEffect[] } {
  const errors: RendererError[] = [];
  const effects: RendererEffect[] = [];
  let current = state;
  for (const message of messages) {
    const result = applyA2uiMessage(current, message);
    current = result.state;
    if (result.ok) effects.push(...result.effects);
    else errors.push(result.error);
  }
  return { state: current, errors, effects };
}
