import { describe, expect, test } from "bun:test";
import { graphColumns, graphDirection, layoutGraph } from "@ui/lib/graph-layout";
import { timeDomain, timePercent, timeTicks } from "@ui/lib/time-scale";
import { GRAPH_SAMPLE, STATE_MACHINE } from "./viz-samples";

const ids = (nodes: readonly { id: string }[]) => nodes.map((node) => node.id);

describe("layoutGraph", () => {
  test("puts every node on the layer after its deepest parent", () => {
    const { layers, back } = layoutGraph(ids(GRAPH_SAMPLE.nodes), GRAPH_SAMPLE.edges);
    expect(layers).toEqual([
      ["hook"],
      ["github", "crm"],
      ["classify"],
      ["approve"],
      ["slack", "mail"],
    ]);
    expect(back.size).toBe(0);
  });

  test("breaks cycles so state machines still get layers", () => {
    const { layers, back } = layoutGraph(ids(STATE_MACHINE.nodes), STATE_MACHINE.edges);
    expect(layers.flat().sort()).toEqual(["draft", "live", "paused", "review"]);
    expect(layers[0]).toEqual(["draft"]);
    expect([...back].sort()).toEqual(["paused->live", "review->draft"]);
  });

  test("ignores self loops and edges to unknown nodes", () => {
    const { layers } = layoutGraph(
      ["a", "b"],
      [
        { from: "a", to: "a" },
        { from: "a", to: "x" },
        { from: "a", to: "b" },
      ],
    );
    expect(layers).toEqual([["a"], ["b"]]);
  });

  test("orders a layer by the position of its parents", () => {
    const { layers } = layoutGraph(
      ["r", "a", "b", "x", "y"],
      [
        { from: "r", to: "a" },
        { from: "r", to: "b" },
        { from: "b", to: "x" },
        { from: "a", to: "y" },
      ],
    );
    expect(layers[2]).toEqual(["y", "x"]);
  });

  test("stays deterministic and finishes on large graphs", () => {
    const nodes = Array.from({ length: 40 }, (_, i) => `n${i}`);
    const edges = Array.from({ length: 80 }, (_, i) => ({
      from: `n${i % 40}`,
      to: `n${(i * 7 + 3) % 40}`,
    }));
    const first = layoutGraph(nodes, edges);
    expect(layoutGraph(nodes, edges)).toEqual(first);
    expect(first.layers.flat()).toHaveLength(40);
  });
});

describe("graph fit", () => {
  test("goes top-down until every layer fits side by side", () => {
    expect(graphDirection(null, 3)).toBe("down");
    expect(graphDirection(358, 5)).toBe("down");
    expect(graphDirection(1392, 5)).toBe("right");
    expect(graphColumns(358, 6)).toBe(2);
    expect(graphColumns(null, 6)).toBe(1);
  });
});

describe("time scale", () => {
  test("pads the domain and maps times to percent", () => {
    const from = Date.UTC(2026, 11, 4, 6);
    const to = Date.UTC(2026, 11, 4, 18);
    const domain = timeDomain([from, to]);
    if (!domain) throw new Error("domain");
    expect(timePercent(from, domain)).toBeGreaterThan(0);
    expect(timePercent(to, domain)).toBeLessThan(100);
    expect(timePercent(to + 1e9, domain)).toBe(100);
    expect(timeDomain([])).toBeNull();
  });

  test("picks round ticks within the budget", () => {
    const domain = { from: Date.UTC(2026, 11, 4, 6), to: Date.UTC(2026, 11, 4, 18) };
    const ticks = timeTicks(domain, 4);
    expect(ticks.length).toBeLessThanOrEqual(4);
    expect(ticks.every((tick) => tick % 3_600_000 === 0)).toBe(true);
  });
});
