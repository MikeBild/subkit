import { type AliasScope, resolveSpecifier } from "./import-graph.ts";
import type { ImportRef } from "./imports.ts";

export type ImportGraph = ReadonlyMap<string, readonly string[]>;

export interface CycleSource {
  files: readonly string[];
  importsOf: (path: string) => readonly ImportRef[];
  scopes: readonly AliasScope[];
  exists: (path: string) => boolean;
}

export function buildRuntimeImportGraph(source: CycleSource): ImportGraph {
  const inScope = new Set(source.files);
  const graph = new Map<string, string[]>();
  for (const file of [...source.files].sort()) {
    const targets = new Set<string>();
    for (const ref of source.importsOf(file)) {
      if (ref.typeOnly) continue;
      const target = resolveSpecifier(file, ref.specifier, source.scopes, source.exists);
      if (inScope.has(target)) targets.add(target);
    }
    graph.set(file, [...targets].sort());
  }
  return graph;
}

function stronglyConnected(graph: ImportGraph): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  let next = 0;
  for (const root of [...graph.keys()].sort()) {
    if (index.has(root)) continue;
    const work: Array<{ node: string; edge: number }> = [{ node: root, edge: 0 }];
    index.set(root, next);
    low.set(root, next);
    next++;
    stack.push(root);
    onStack.add(root);
    while (work.length > 0) {
      const frame = work[work.length - 1]!;
      const edges = graph.get(frame.node) ?? [];
      if (frame.edge < edges.length) {
        const target = edges[frame.edge++]!;
        if (!index.has(target)) {
          index.set(target, next);
          low.set(target, next);
          next++;
          stack.push(target);
          onStack.add(target);
          work.push({ node: target, edge: 0 });
        } else if (onStack.has(target)) {
          low.set(frame.node, Math.min(low.get(frame.node)!, index.get(target)!));
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low.set(parent.node, Math.min(low.get(parent.node)!, low.get(frame.node)!));
      if (low.get(frame.node) !== index.get(frame.node)) continue;
      const component: string[] = [];
      let member: string;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        component.push(member);
      } while (member !== frame.node);
      out.push(component);
    }
  }
  return out;
}

function importOrder(graph: ImportGraph, members: ReadonlySet<string>): string[] {
  const start = [...members].sort()[0]!;
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (node: string) => {
    seen.add(node);
    order.push(node);
    for (const target of graph.get(node) ?? []) {
      if (members.has(target) && !seen.has(target)) visit(target);
    }
  };
  visit(start);
  return order;
}

export function findImportCycles(graph: ImportGraph): string[][] {
  const cycles: string[][] = [];
  for (const component of stronglyConnected(graph)) {
    const selfImport = component.length === 1 && graph.get(component[0]!)?.includes(component[0]!);
    if (component.length < 2 && !selfImport) continue;
    cycles.push(importOrder(graph, new Set(component)));
  }
  return cycles.sort((a, b) => a[0]!.localeCompare(b[0]!));
}

const SEPARATOR = " -> ";

export function formatCycle(cycle: readonly string[]): string {
  return cycle.join(SEPARATOR);
}

export function parseCycleAllowlist(text: string): string[][] {
  const out: string[][] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    out.push(
      line
        .split("->")
        .map((part) => part.trim())
        .filter((part) => part !== ""),
    );
  }
  return out;
}

export interface UnlistedCycle {
  cycle: string[];
  added: string[];
}

export interface CycleReport {
  unlisted: UnlistedCycle[];
  shrunk: string[][];
  stale: string[][];
}

export function compareCycles(
  cycles: readonly (readonly string[])[],
  allowlist: readonly (readonly string[])[],
): CycleReport {
  const listed = allowlist.map((line) => new Set(line));
  const known = new Set(allowlist.flat());
  const used = new Set<number>();
  const unlisted: UnlistedCycle[] = [];
  const shrunk: string[][] = [];
  for (const cycle of cycles) {
    const at = listed.findIndex((line) => cycle.every((file) => line.has(file)));
    if (at === -1) {
      unlisted.push({ cycle: [...cycle], added: cycle.filter((file) => !known.has(file)) });
      continue;
    }
    used.add(at);
    if (cycle.length < listed[at]!.size) shrunk.push([...cycle]);
  }
  const stale = allowlist.filter((_, at) => !used.has(at)).map((line) => [...line]);
  return { unlisted, shrunk, stale };
}

export function shortestLoop(
  graph: ImportGraph,
  members: readonly string[],
  start: string,
): string[] {
  const inside = new Set(members);
  const previous = new Map<string, string>();
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head]!;
    for (const target of graph.get(node) ?? []) {
      if (!inside.has(target)) continue;
      if (target === start) {
        const loop = [node];
        for (let at = node; at !== start; at = previous.get(at)!) loop.push(previous.get(at)!);
        return loop.reverse();
      }
      if (previous.has(target)) continue;
      previous.set(target, node);
      queue.push(target);
    }
  }
  return [start];
}

const FULL_LIST_LIMIT = 25;

export function describeUnlistedCycle(graph: ImportGraph, entry: UnlistedCycle): string {
  if (entry.cycle.length <= FULL_LIST_LIMIT) return formatCycle(entry.cycle);
  const start = entry.added[0] ?? entry.cycle[0]!;
  const joined =
    entry.added.length > 0
      ? `new in it: ${entry.added.slice(0, 10).join(", ")}${entry.added.length > 10 ? `, ... (${entry.added.length - 10} more)` : ""}`
      : "it joins cycles that are listed separately";
  return `cycle of ${entry.cycle.length} files starting at ${entry.cycle[0]}; ${joined}; shortest loop: ${formatCycle(shortestLoop(graph, entry.cycle, start))}`;
}

export function shrinkCycleAllowlist(
  cycles: readonly (readonly string[])[],
  allowlist: readonly (readonly string[])[],
  acceptNew = false,
): string[][] {
  const listed = allowlist.map((line) => new Set(line));
  return cycles
    .filter((cycle) => acceptNew || listed.some((line) => cycle.every((file) => line.has(file))))
    .map((cycle) => [...cycle]);
}

export function renderCycleAllowlist(
  header: readonly string[],
  cycles: readonly (readonly string[])[],
): string {
  const body = [...cycles].map(formatCycle).sort();
  return `${[...header.map((line) => `# ${line}`.trimEnd()), "", ...body].join("\n")}\n`;
}

export const IMPORT_CYCLES_ALLOWLIST = "apps/engine/scripts/audit/allowlists/import-cycles.txt";

export interface CycleCheckResult {
  id: "import_cycles";
  status: "PASS" | "FAIL";
  message: string;
}

export function evaluateImportCycles(graph: ImportGraph, allowlistText: string): CycleCheckResult {
  const allowlist = parseCycleAllowlist(allowlistText);
  const report = compareCycles(findImportCycles(graph), allowlist);
  const shrunkNote =
    report.shrunk.length > 0
      ? `; ${report.shrunk.length} listed cycle(s) shrank, run --update-baseline to tighten them`
      : "";
  if (report.unlisted.length === 0 && report.stale.length === 0) {
    return {
      id: "import_cycles",
      status: "PASS",
      message:
        allowlist.length === 0
          ? "no runtime import cycles in apps/engine/src"
          : `${allowlist.length} cycle(s) allowlisted in ${IMPORT_CYCLES_ALLOWLIST}, none new or grown${shrunkNote}`,
    };
  }
  const lines = [
    ...report.unlisted.map((entry) => `new or grown: ${describeUnlistedCycle(graph, entry)}`),
    ...report.stale.map(
      (line) =>
        `stale allowlist line (the cycle is gone or split), remove it or run --update-baseline: ${formatCycle(line.slice(0, FULL_LIST_LIMIT))}${line.length > FULL_LIST_LIMIT ? " -> ..." : ""}`,
    ),
  ];
  return {
    id: "import_cycles",
    status: "FAIL",
    message: `${lines.length} runtime import cycle problem(s) in apps/engine/src (type-only imports are ignored; break the cycle by moving shared code into a leaf module or importing types with \`import type\`); the allowlist only shrinks (${IMPORT_CYCLES_ALLOWLIST}):\n  ${lines.join("\n  ")}`,
  };
}
