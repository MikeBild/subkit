import { useI18n } from "@ui/lib/ui-context";
import { createContext, type ReactNode, useContext } from "react";
import type { CardLabels } from "../cards/labels.ts";
import { ChecksSchema } from "../catalog/define.ts";
import {
  type EvalContext,
  evaluate,
  evaluateCheck,
  toBoolean,
  toDisplayString,
  type ValidationResult,
} from "../protocol/functions.ts";
import {
  formatPointer,
  getAt,
  type JsonValue,
  type PointerTokens,
  resolveScopedPath,
} from "../protocol/json-pointer.ts";
import type { ComponentEnvelope } from "../protocol/schema.ts";
import type { SurfaceState } from "../protocol/surface.ts";

export interface Scope {
  readonly tokens: PointerTokens;
  readonly index?: number | undefined;
}

export const ROOT_SCOPE: Scope = { tokens: [] };

export interface SurfaceRuntime {
  readonly surface: SurfaceState;
  readonly closed: boolean;
  readonly locale: string;
  readonly write: (pointer: string, value: JsonValue | null) => void;
  readonly fire: (component: ComponentEnvelope, scope: Scope, action: unknown) => void;
  readonly renderChild: (id: string, scope: Scope) => ReactNode;
}

const SurfaceContext = createContext<SurfaceRuntime | null>(null);

export const SurfaceProvider = SurfaceContext.Provider;

export function useSurface(): SurfaceRuntime {
  const runtime = useContext(SurfaceContext);
  if (!runtime) throw new Error("useSurface needs an A2uiSurface");
  return runtime;
}

export function useLabels(): CardLabels {
  return useI18n().t.catalog;
}

export function evalContext(
  runtime: SurfaceRuntime,
  scope: Scope,
  extra: Partial<EvalContext> = {},
): EvalContext {
  return {
    dataModel: runtime.surface.dataModel,
    scope: scope.tokens,
    index: scope.index,
    locale: runtime.locale,
    ...extra,
  };
}

export function useValue(value: unknown, scope: Scope): JsonValue | undefined {
  const runtime = useSurface();
  const result = evaluate(value, evalContext(runtime, scope));
  return result.ok ? result.value : undefined;
}

export function useText(value: unknown, scope: Scope): string {
  return toDisplayString(useValue(value, scope));
}

export function useFlag(value: unknown, scope: Scope, fallback = false): boolean {
  const resolved = useValue(value, scope);
  return resolved === undefined ? fallback : toBoolean(resolved);
}

export function boundPointer(value: unknown, scope: Scope): string | null {
  if (typeof value !== "object" || value === null || !("@path" in value)) return null;
  const path = value["@path"];
  if (typeof path !== "string") return null;
  const tokens = resolveScopedPath(path, scope.tokens);
  if (!tokens) return null;
  return formatPointer(tokens);
}

export function readBound(
  runtime: SurfaceRuntime,
  value: unknown,
  scope: Scope,
): JsonValue | undefined {
  const pointer = boundPointer(value, scope);
  if (pointer === null) {
    const result = evaluate(value, evalContext(runtime, scope));
    return result.ok ? result.value : undefined;
  }
  const tokens = resolveScopedPath(pointer, []);
  return tokens ? getAt(runtime.surface.dataModel, tokens) : undefined;
}

export function useChecks(component: ComponentEnvelope, scope: Scope): ValidationResult[] {
  const runtime = useSurface();
  const parsed = ChecksSchema.safeParse(component["@checks"]);
  if (!parsed.success || !parsed.data) return [];
  return parsed.data.flatMap((rule) => {
    const result = evaluateCheck(rule.condition, rule.message, evalContext(runtime, scope));
    return result.valid ? [] : [result];
  });
}
