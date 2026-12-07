import { KindIcon } from "@ui/atoms/kind-icon";
import {
  DEFAULT_ENTITY_RULES,
  type EntityKind,
  type EntityRule,
  entityKindOf,
  type FlowToken,
} from "@ui/lib/flow-vocabulary";
import { cn } from "@ui/lib/utils";
import type { ReactNode } from "react";

export function EntityCell({
  name,
  meta,
  kind,
  fallback = "plug",
  token,
  rules = DEFAULT_ENTITY_RULES,
  size = "md",
  className,
}: {
  name: string;
  meta?: ReactNode;
  kind?: EntityKind | undefined;
  fallback?: EntityKind;
  token?: FlowToken | undefined;
  rules?: readonly EntityRule[];
  size?: "sm" | "md";
  className?: string | undefined;
}) {
  return (
    <span data-slot="entity-cell" className={cn("flex min-w-0 items-center gap-3", className)}>
      <KindIcon kind={kind ?? entityKindOf(name, rules) ?? fallback} token={token} size={size} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium text-foreground">{name}</span>
        {meta ? <span className="truncate text-xs text-muted-foreground">{meta}</span> : null}
      </span>
    </span>
  );
}
