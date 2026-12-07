import { Skeleton } from "@ui/atoms/skeleton";
import { useI18n, useUi } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { type ReactNode, useMemo, useSyncExternalStore } from "react";
import { type CardState, CardStateSchema } from "../cards/kinds.ts";
import { evaluate } from "../protocol/functions.ts";
import { isJsonObject } from "../protocol/json-pointer.ts";
import {
  A2UI_VERSION,
  type ActionMessage,
  ActionMessageSchema,
  ActionSchema,
  type ComponentEnvelope,
  type RendererError,
} from "../protocol/schema.ts";
import { BASIC_REGISTRY } from "./basic-components.tsx";
import {
  evalContext,
  ROOT_SCOPE,
  type Scope,
  SurfaceProvider,
  type SurfaceRuntime,
} from "./context.tsx";
import { ResultViewEntry } from "./ResultView.tsx";
import { type ComponentRegistry, createRegistry } from "./registry.tsx";
import { SUBKIT_REGISTRY } from "./subkit-components.tsx";
import type { SurfaceStore } from "./surface-store.ts";
import { VaultItemViewEntry } from "./VaultItemView.tsx";
import { VIZ_REGISTRY } from "./viz-components.tsx";

export const DEFAULT_REGISTRY: ComponentRegistry = createRegistry(
  BASIC_REGISTRY,
  SUBKIT_REGISTRY,
  VIZ_REGISTRY,
  [ResultViewEntry, VaultItemViewEntry],
);

export interface RendererDataModel {
  readonly version: typeof A2UI_VERSION;
  readonly surfaces: Readonly<Record<string, unknown>>;
}

export interface A2uiSurfaceProps {
  readonly store: SurfaceStore;
  readonly surfaceId: string;
  readonly onAction: (action: ActionMessage, dataModel?: RendererDataModel) => void;
  readonly onError?: (error: RendererError) => void;
  readonly registry?: ComponentRegistry;
  readonly className?: string;
}

function cardState(value: unknown): CardState | null {
  const parsed = CardStateSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function A2uiSurface({
  store,
  surfaceId,
  onAction,
  onError,
  registry = DEFAULT_REGISTRY,
  className,
}: A2uiSurfaceProps) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const { t, lang } = useI18n();
  const { now } = useUi();
  const labels = t.catalog;
  const surface = state.surfaces[surfaceId];
  const status = cardState(surface?.dataModel.state);
  const closed = status !== null && status !== "open";

  const runtime = useMemo<SurfaceRuntime | null>(() => {
    if (!surface) return null;
    const report = (code: string, message: string) => onError?.({ code, message, surfaceId });
    const self: SurfaceRuntime = {
      surface,
      closed,
      locale: lang === "de" ? "de-DE" : "en-US",
      write: (pointer, value) => store.write(surfaceId, pointer, value),
      fire: (component: ComponentEnvelope, scope: Scope, raw: unknown) => {
        if (closed) return;
        const action = ActionSchema.safeParse(raw);
        if (!action.success) return report("VALIDATION_FAILED", "invalid action");
        if ("functionCall" in action.data) {
          const result = evaluate(
            action.data.functionCall,
            evalContext(self, scope, {
              userActivation: true,
              openUrl: (url) => window.open(url, "_blank", "noopener,noreferrer"),
            }),
          );
          if (!result.ok) report(result.error.code, result.error.message);
          return;
        }
        const { name, context, userMessage } = action.data.event;
        const resolved = evaluate(context ?? {}, evalContext(self, scope));
        const message =
          userMessage === undefined ? undefined : evaluate(userMessage, evalContext(self, scope));
        if (!resolved.ok) return report(resolved.error.code, resolved.error.message);
        const candidate = ActionMessageSchema.safeParse({
          version: A2UI_VERSION,
          action: {
            name,
            surfaceId,
            sourceComponentId: component.id,
            timestamp: new Date(now()).toISOString(),
            context: isJsonObject(resolved.value) ? resolved.value : {},
            ...(message?.ok && typeof message.value === "string"
              ? { userMessage: message.value }
              : {}),
          },
        });
        if (!candidate.success)
          return report("VALIDATION_FAILED", "action does not match the schema");
        onAction(
          candidate.data,
          surface.sendDataModel
            ? { version: A2UI_VERSION, surfaces: { [surfaceId]: surface.dataModel } }
            : undefined,
        );
      },
      renderChild: (id: string, scope: Scope): ReactNode => {
        const component = surface.components[id];
        if (!component) return <Skeleton className="h-4 w-24" />;
        const item = registry[component.component];
        if (!item)
          return (
            <p className="text-xs text-muted-foreground">{labels.unknown(component.component)}</p>
          );
        return (
          item.render(component, scope) ?? (
            <p className="text-xs text-destructive-ink">{labels.validation.invalid}</p>
          )
        );
      },
    };
    return self;
  }, [surface, closed, lang, store, surfaceId, onAction, onError, registry, labels, now]);

  if (!runtime) {
    return (
      <div aria-busy="true" className={cn("rounded-xl border p-4", className)}>
        <Skeleton className="h-4 w-40" />
      </div>
    );
  }
  return (
    <section
      data-surface-id={surfaceId}
      data-state={status ?? undefined}
      aria-busy={surface?.components.root ? undefined : true}
      className={cn("flex flex-col gap-2", className)}
    >
      <SurfaceProvider value={runtime}>
        <fieldset disabled={closed} className={cn("contents", closed && "[&>*]:opacity-60")}>
          {runtime.renderChild("root", ROOT_SCOPE)}
        </fieldset>
      </SurfaceProvider>
      {closed && status ? (
        <p role="status" className="text-xs text-muted-foreground">
          <span className="font-medium">{labels.state[status]}</span> · {labels.closed}
        </p>
      ) : null}
    </section>
  );
}
