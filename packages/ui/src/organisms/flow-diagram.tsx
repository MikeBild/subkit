import { FlowNode } from "@ui/atoms/flow-node";
import { KindIcon } from "@ui/atoms/kind-icon";
import type { Tone } from "@ui/atoms/pill";
import { StatusDot } from "@ui/atoms/status-dot";
import { useElementWidth } from "@ui/hooks/use-element-width";
import { type FlowArrow, type FlowDensity, flowArrow, flowColumns } from "@ui/lib/flow-layout";
import {
  DEFAULT_ENTITY_RULES,
  type EntityKind,
  type EntityRule,
  type FlowStep,
  type ResolvedFlowStep,
  resolveFlow,
} from "@ui/lib/flow-vocabulary";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/molecules/tooltip";
import { ArrowDown, ArrowRight, CornerDownLeft } from "lucide-react";
import { useRef } from "react";

export interface FlowStepStatus {
  tone: Tone;
  label: string;
  pulse?: boolean | undefined;
}

export interface FlowDiagramStep extends FlowStep {
  effect?: string | undefined;
  stat?: string | undefined;
  status?: FlowStepStatus | undefined;
  uses?: readonly { label: string; kind?: EntityKind | undefined }[] | undefined;
}

function Arrow({ kind }: { kind: FlowArrow }) {
  const icon = "size-4 shrink-0 text-muted-foreground";
  switch (kind) {
    case "next":
      return <ArrowRight aria-hidden data-arrow="next" className={icon} />;
    case "turn":
      return <CornerDownLeft aria-hidden data-arrow="turn" className={icon} />;
    case "down":
      return <ArrowDown aria-hidden data-arrow="down" className={icon} />;
    case "end":
      return null;
  }
}

function Label({ text, full, className }: { text: string; full: string; className: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-slot="flow-label"
          className={cn(
            "min-w-0 cursor-default rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          {text}
        </button>
      </TooltipTrigger>
      <TooltipContent>{full}</TooltipContent>
    </Tooltip>
  );
}

function StatusMark({ status }: { status: FlowStepStatus | undefined }) {
  if (!status) return null;
  return (
    <>
      <StatusDot tone={status.tone} pulse={status.pulse ?? false} />
      <span className="sr-only">{status.label}</span>
    </>
  );
}

function CompactNode({
  step,
  source,
}: {
  step: ResolvedFlowStep;
  source?: FlowDiagramStep | undefined;
}) {
  return (
    <div
      data-role={step.role}
      data-slot="flow-node"
      className="flex h-9 min-w-0 flex-1 items-center gap-1.5 overflow-hidden rounded-md border bg-card px-2 text-xs"
    >
      <FlowNode role={step.role} kind={step.kind} size="mini" />
      <Label text={step.label} full={step.text} className="flex-1 truncate font-medium" />
      <StatusMark status={source?.status} />
      {source?.stat ? (
        <span className="shrink-0 tabular-nums text-muted-foreground">{source.stat}</span>
      ) : null}
    </div>
  );
}

function LargeNode({
  step,
  source,
}: {
  step: ResolvedFlowStep;
  source?: FlowDiagramStep | undefined;
}) {
  const { t } = useI18n();
  return (
    <div
      data-role={step.role}
      data-slot="flow-node"
      className="flex min-w-0 flex-1 flex-col gap-2 self-stretch overflow-hidden rounded-panel border bg-card p-3"
    >
      <div className="flex min-w-0 items-center gap-2">
        <FlowNode role={step.role} kind={step.kind} />
        <span className="truncate text-xs font-semibold text-muted-foreground">
          {t.flow.role[step.role]}
        </span>
        <span className="ml-auto flex items-center gap-1">
          <StatusMark status={source?.status} />
        </span>
      </div>
      <Label
        text={step.label}
        full={step.text}
        className="line-clamp-2 break-words text-sm font-semibold"
      />
      {step.detail ? (
        <p className="line-clamp-3 break-words text-sm text-muted-foreground">{step.detail}</p>
      ) : null}
      {source?.uses?.length ? (
        <section className="flex min-w-0 flex-wrap items-center gap-1" aria-label={t.flow.uses}>
          {source.uses.map((use) => (
            <span key={use.label} className="inline-flex min-w-0 items-center gap-1 text-xs">
              <KindIcon kind={use.kind ?? "plug"} token="read" size="xs" />
              <span className="truncate">{use.label}</span>
            </span>
          ))}
        </section>
      ) : null}
      {source?.effect || source?.stat ? (
        <div className="mt-auto flex min-w-0 flex-wrap justify-between gap-2 text-xs text-muted-foreground">
          {source.effect ? <span className="truncate">{source.effect}</span> : null}
          {source.stat ? <span className="tabular-nums">{source.stat}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export function FlowDiagram({
  steps,
  rules = DEFAULT_ENTITY_RULES,
  label,
  density = "large",
  maxColumns,
  className,
}: {
  steps: readonly FlowDiagramStep[];
  rules?: readonly EntityRule[];
  label?: string | undefined;
  density?: FlowDensity;
  maxColumns?: number | undefined;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const frame = useRef<HTMLDivElement>(null);
  const width = useElementWidth(frame);
  const resolved = resolveFlow(steps, rules);
  const columns = flowColumns(width, resolved.length, density, maxColumns);
  const Node = density === "compact" ? CompactNode : LargeNode;
  return (
    <div
      ref={frame}
      data-slot="flow-diagram"
      data-columns={columns}
      className={cn("w-full min-w-0", className)}
    >
      <ol
        aria-label={label ?? t.flow.diagram}
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {resolved.map((step, index) => {
          const arrow = flowArrow(index, resolved.length, columns);
          return (
            <li
              key={step.key}
              className={cn(
                "flex min-w-0 gap-2",
                columns === 1 ? "flex-col items-stretch" : "flex-row items-center",
              )}
            >
              <Node step={step} source={steps[index]} />
              {columns > 1 ? (
                <span className="flex w-4 shrink-0 justify-center">
                  <Arrow kind={arrow} />
                </span>
              ) : (
                <span className="flex justify-center">
                  <Arrow kind={arrow} />
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
