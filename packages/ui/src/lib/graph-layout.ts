import type { EntityKind, StepRole } from "./flow-vocabulary";
import type { StatusState } from "./status-vocabulary";

export interface GraphNode {
  id: string;
  label: string;
  detail?: string | undefined;
  kind?: EntityKind | undefined;
  role?: StepRole | undefined;
  status?: StatusState | undefined;
}

export interface GraphEdge {
  from: string;
  to: string;
  label?: string | undefined;
}

export interface GraphEdgeRef {
  from: string;
  to: string;
}

export interface GraphLayout {
  layers: string[][];
  back: ReadonlySet<string>;
}

export const edgeKey = (edge: GraphEdgeRef): string => `${edge.from}->${edge.to}`;

export const GRAPH_NODE_MIN = 132;
export const GRAPH_GAP = 12;

function backEdges(ids: readonly string[], edges: readonly GraphEdgeRef[]): Set<string> {
  const out = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const edge of edges) out.get(edge.from)?.push(edge.to);
  const state = new Map<string, "open" | "done">();
  const back = new Set<string>();
  const visit = (start: string) => {
    const stack: { id: string; next: number }[] = [{ id: start, next: 0 }];
    state.set(start, "open");
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      if (!frame) break;
      const targets = out.get(frame.id) ?? [];
      const target = targets[frame.next];
      if (target === undefined) {
        state.set(frame.id, "done");
        stack.pop();
        continue;
      }
      frame.next += 1;
      const seen = state.get(target);
      if (seen === "open") back.add(edgeKey({ from: frame.id, to: target }));
      else if (seen === undefined) {
        state.set(target, "open");
        stack.push({ id: target, next: 0 });
      }
    }
  };
  for (const id of ids) if (!state.has(id)) visit(id);
  return back;
}

export function layoutGraph(ids: readonly string[], edges: readonly GraphEdgeRef[]): GraphLayout {
  const known = new Set(ids);
  const valid = edges.filter(
    (edge) => known.has(edge.from) && known.has(edge.to) && edge.from !== edge.to,
  );
  const back = backEdges(ids, valid);
  const forward = valid.filter((edge) => !back.has(edgeKey(edge)));
  const incoming = new Map<string, string[]>(ids.map((id) => [id, []]));
  const indegree = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const edge of forward) {
    incoming.get(edge.to)?.push(edge.from);
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
  }
  const rank = new Map<string, number>();
  const queue = ids.filter((id) => (indegree.get(id) ?? 0) === 0);
  const remaining = new Map(indegree);
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === undefined) break;
    const parents = incoming.get(id) ?? [];
    rank.set(id, parents.length === 0 ? 0 : Math.max(...parents.map((p) => rank.get(p) ?? 0)) + 1);
    for (const edge of forward)
      if (edge.from === id) {
        const left = (remaining.get(edge.to) ?? 0) - 1;
        remaining.set(edge.to, left);
        if (left === 0) queue.push(edge.to);
      }
  }
  const depth = Math.max(0, ...rank.values());
  const layers: string[][] = Array.from({ length: depth + 1 }, () => []);
  for (const id of ids) layers[rank.get(id) ?? 0]?.push(id);
  const position = new Map<string, number>();
  layers.forEach((layer) => {
    layer.forEach((id, index) => {
      position.set(id, index);
    });
  });
  for (let index = 1; index < layers.length; index += 1) {
    const layer = layers[index] ?? [];
    const weight = (id: string) => {
      const parents = incoming.get(id) ?? [];
      if (parents.length === 0) return position.get(id) ?? 0;
      return parents.reduce((sum, p) => sum + (position.get(p) ?? 0), 0) / parents.length;
    };
    const ordered = layer
      .map((id, order) => ({ id, order, weight: weight(id) }))
      .sort((a, b) => a.weight - b.weight || a.order - b.order)
      .map((item) => item.id);
    layers[index] = ordered;
    ordered.forEach((id, order) => {
      position.set(id, order);
    });
  }
  return { layers: layers.filter((layer) => layer.length > 0), back };
}

export type GraphDirection = "right" | "down";

export const GRAPH_LAYER_GAP = { plain: 48, labelled: 112 } as const;

export function graphDirection(
  width: number | null,
  layers: number,
  gap: number = GRAPH_LAYER_GAP.plain,
): GraphDirection {
  if (width === null || width <= 0) return "down";
  const needed = layers * GRAPH_NODE_MIN + (layers - 1) * gap;
  return needed <= width ? "right" : "down";
}

export function graphColumns(width: number | null, size: number): number {
  if (width === null || width <= 0) return 1;
  const fit = Math.floor((width + GRAPH_GAP) / (GRAPH_NODE_MIN + GRAPH_GAP));
  return Math.max(1, Math.min(size, fit));
}
