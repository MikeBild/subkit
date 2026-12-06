import { FlowNode } from "@ui/atoms/flow-node";
import {
  DEFAULT_ENTITY_RULES,
  type EntityRule,
  type FlowStep,
  resolveFlow,
} from "@ui/lib/flow-vocabulary";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/molecules/tooltip";
import { ChevronRight } from "lucide-react";

export function FlowChain({
  steps,
  size = "mini",
  rules = DEFAULT_ENTITY_RULES,
  label,
  wrap = size === "large",
  className,
}: {
  steps: readonly FlowStep[];
  size?: "mini" | "large";
  wrap?: boolean;
  rules?: readonly EntityRule[];
  label?: string | undefined;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const resolved = resolveFlow(steps, rules);
  const summary = label ?? t.flow.chain(resolved.map((step) => step.text).join(" → "));
  return (
    <span
      role="img"
      aria-label={summary}
      data-slot="flow-chain"
      data-size={size}
      data-wrap={wrap}
      className={cn(
        "inline-flex min-w-0 max-w-full items-center",
        wrap ? "flex-wrap gap-y-1" : "flex-nowrap overflow-hidden",
        size === "mini" ? "gap-0.5" : "gap-1",
        className,
      )}
    >
      {resolved.map((step, index) => (
        <span key={step.key} className="inline-flex shrink-0 items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex" data-role={step.role}>
                <FlowNode role={step.role} kind={step.kind} size={size} />
              </span>
            </TooltipTrigger>
            <TooltipContent>{step.text}</TooltipContent>
          </Tooltip>
          {index < resolved.length - 1 ? (
            <ChevronRight
              aria-hidden
              className={cn(
                "shrink-0 text-muted-foreground",
                size === "mini" ? "size-3" : "size-4",
              )}
            />
          ) : null}
        </span>
      ))}
    </span>
  );
}
