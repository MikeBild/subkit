import { KindIcon } from "@ui/atoms/kind-icon";
import { StatusDot } from "@ui/atoms/status-dot";
import { useElementWidth } from "@ui/hooks/use-element-width";
import { ROLE_KIND } from "@ui/lib/flow-vocabulary";
import {
  edgeKey,
  GRAPH_LAYER_GAP,
  type GraphDirection,
  type GraphEdge,
  type GraphNode,
  graphDirection,
  layoutGraph,
} from "@ui/lib/graph-layout";
import { STATUS_PILL_TONE, STATUS_TONE, statusWord } from "@ui/lib/status-vocabulary";
import { useI18n } from "@ui/lib/ui-context";
import { cn } from "@ui/lib/utils";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";

export type { GraphEdge, GraphNode };

interface EdgePath {
  key: string;
  d: string;
  label?: string | undefined;
  x: number;
  y: number;
  back: boolean;
  anchor: "middle" | "end";
}

const DOT_TONE = STATUS_PILL_TONE;

function measure(
  frame: HTMLElement,
  edges: readonly GraphEdge[],
  back: ReadonlySet<string>,
  direction: GraphDirection,
): EdgePath[] {
  const origin = frame.getBoundingClientRect();
  const boxes = new Map<string, DOMRect>();
  for (const node of frame.querySelectorAll<HTMLElement>("[data-node-id]"))
    boxes.set(node.dataset.nodeId ?? "", node.getBoundingClientRect());
  return edges.flatMap((edge) => {
    const a = boxes.get(edge.from);
    const b = boxes.get(edge.to);
    if (!a || !b || edge.from === edge.to) return [];
    const isBack = back.has(edgeKey(edge));
    const rel = (x: number, y: number) => [x - origin.left, y - origin.top] as const;
    const [x1, y1] =
      direction === "down"
        ? rel(a.left + a.width * (isBack ? 0.2 : 0.5), isBack ? a.top : a.bottom)
        : rel(isBack ? a.left : a.right, a.top + a.height / 2);
    const [x2, y2] =
      direction === "down"
        ? rel(b.left + b.width * (isBack ? 0.2 : 0.5), isBack ? b.bottom : b.top)
        : rel(isBack ? b.right : b.left, b.top + b.height / 2);
    const bend = isBack ? -36 : 0;
    const d =
      direction === "down"
        ? `M${x1},${y1} C${x1 + bend},${(y1 + y2) / 2} ${x2 + bend},${(y1 + y2) / 2} ${x2},${y2}`
        : `M${x1},${y1} C${(x1 + x2) / 2},${y1 + bend} ${(x1 + x2) / 2},${y2 + bend} ${x2},${y2}`;
    return [
      {
        key: `${edgeKey(edge)}-${edge.label ?? ""}`,
        d,
        label: edge.label,
        x: (x1 + x2) / 2 + (direction === "down" && isBack ? bend * 0.75 - 4 : 0),
        y: (y1 + y2) / 2 + (direction === "right" ? bend * 0.75 : 0),
        back: isBack,
        anchor: direction === "down" && isBack ? "end" : "middle",
      },
    ];
  });
}

function Node({ node }: { node: GraphNode }) {
  const kind = node.kind ?? (node.role ? ROLE_KIND[node.role] : "plug");
  return (
    <div
      data-node-id={node.id}
      data-slot="graph-node"
      className="flex min-w-0 max-w-full items-center gap-1.5 rounded-md border bg-card px-2 py-1.5 text-xs"
    >
      <KindIcon kind={kind} token={node.role} size="xs" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{node.label}</span>
        {node.detail ? (
          <span className="block truncate text-muted-foreground">{node.detail}</span>
        ) : null}
      </span>
      {node.status ? (
        <StatusDot tone={DOT_TONE[STATUS_TONE[node.status]]} pulse={node.status === "running"} />
      ) : null}
    </div>
  );
}

export function GraphDiagram({
  nodes,
  edges,
  label,
  className,
}: {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  label: string;
  className?: string | undefined;
}) {
  const { t, lang } = useI18n();
  const marker = useId();
  const frame = useRef<HTMLDivElement>(null);
  const width = useElementWidth(frame);
  const layout = useMemo(
    () =>
      layoutGraph(
        nodes.map((node) => node.id),
        edges,
      ),
    [nodes, edges],
  );
  const labelled = edges.some((edge) => edge.label);
  const direction = graphDirection(
    width,
    layout.layers.length,
    labelled ? GRAPH_LAYER_GAP.labelled : GRAPH_LAYER_GAP.plain,
  );
  const [paths, setPaths] = useState<EdgePath[]>([]);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  useLayoutEffect(() => {
    const node = frame.current;
    if (!node || width === null) return;
    setPaths(measure(node, edges, layout.back, direction));
  }, [width, edges, layout, direction]);
  const name = (id: string) => byId.get(id)?.label ?? id;
  return (
    <figure
      aria-label={label}
      data-slot="graph-diagram"
      data-direction={direction}
      className={cn("min-w-0", className)}
    >
      <ul className="sr-only">
        {nodes.map((node) => {
          const out = edges.filter((edge) => edge.from === node.id);
          const status = node.status ? ` (${statusWord(node.status, lang)})` : "";
          const links =
            out.length === 0
              ? t.viz.noLinks
              : out
                  .map((edge) => {
                    const verb = layout.back.has(edgeKey(edge)) ? t.viz.backTo : t.viz.leadsTo;
                    return `${verb} ${name(edge.to)}${edge.label ? ` (${edge.label})` : ""}`;
                  })
                  .join(", ");
          return <li key={node.id}>{`${node.label}${status}: ${links}`}</li>;
        })}
      </ul>
      <div ref={frame} aria-hidden className="relative w-full min-w-0">
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-0 size-full overflow-visible text-muted-foreground"
        >
          <defs>
            <marker
              id={marker}
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="8"
              markerHeight="8"
              orient="auto-start-reverse"
            >
              <path d="M0,0 L8,4 L0,8 Z" fill="currentColor" />
            </marker>
          </defs>
          {paths.map((path) => (
            <path
              key={path.key}
              d={path.d}
              fill="none"
              stroke="currentColor"
              strokeWidth={1.25}
              opacity={path.back ? 0.6 : 1}
              markerEnd={`url(#${CSS.escape(marker)})`}
            />
          ))}
        </svg>
        <div
          className={cn(
            "relative grid min-w-0",
            direction === "down" ? "grid-cols-1" : "items-center",
            direction === "down"
              ? labelled
                ? "gap-y-14"
                : "gap-y-10"
              : labelled
                ? "gap-x-28"
                : "gap-x-12",
          )}
          style={
            direction === "right"
              ? { gridTemplateColumns: `repeat(${layout.layers.length}, minmax(0, 1fr))` }
              : undefined
          }
        >
          {layout.layers.map((layer, index) => (
            <div
              key={`layer-${index}-${layer[0] ?? ""}`}
              data-slot="graph-layer"
              className={cn(
                "flex min-w-0 gap-3",
                direction === "down" ? "flex-wrap justify-center" : "flex-col justify-center",
              )}
            >
              {layer.map((id) => {
                const node = byId.get(id);
                return node ? (
                  <div
                    key={id}
                    className={
                      direction === "down" ? "min-w-0 max-w-44 flex-[1_1_8.25rem]" : "min-w-0"
                    }
                  >
                    <Node node={node} />
                  </div>
                ) : null;
              })}
            </div>
          ))}
        </div>
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-0 size-full overflow-visible text-muted-foreground"
        >
          {paths.map((path) =>
            path.label ? (
              <text
                key={`${path.key}-label`}
                x={path.x}
                y={path.y}
                textAnchor={path.anchor}
                dominantBaseline="middle"
                className="fill-muted-foreground text-xs"
                stroke="var(--background)"
                strokeWidth={4}
                paintOrder="stroke"
              >
                {path.label.length > 24 ? `${path.label.slice(0, 23)}…` : path.label}
              </text>
            ) : null,
          )}
        </svg>
      </div>
    </figure>
  );
}
