import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildRuntimeImportGraph,
  compareCycles,
  describeUnlistedCycle,
  evaluateImportCycles,
  findImportCycles,
  IMPORT_CYCLES_ALLOWLIST,
  type ImportGraph,
  parseCycleAllowlist,
  renderCycleAllowlist,
  shortestLoop,
  shrinkCycleAllowlist,
} from "../audit/import-cycles.ts";
import { parseTsconfigPaths } from "../audit/import-graph.ts";
import { collectImports } from "../audit/imports.ts";

const src = "apps/engine/src/";
const REPO = join(import.meta.dir, "../../../..");
const BASELINE_CYCLES = 8;
const BASELINE_FILES = 1075;

function graphOf(files: Record<string, string>): ImportGraph {
  const paths = Object.keys(files).map((name) => `${src}${name}`);
  return buildRuntimeImportGraph({
    files: paths,
    importsOf: (path) => collectImports(path, files[path.slice(src.length)] ?? ""),
    scopes: [
      parseTsconfigPaths(
        "",
        JSON.stringify({ compilerOptions: { paths: { "@engine/*": ["./apps/engine/src/*"] } } }),
      ),
    ],
    exists: (path) => paths.includes(path),
  });
}

const check = (files: Record<string, string>, allowlist = "") =>
  evaluateImportCycles(graphOf(files), allowlist);

describe("import cycle check fixtures", () => {
  test("a two-file runtime cycle fails and is reported in import order", () => {
    const result = check({
      "a.ts": 'import { b } from "./b.ts";\nexport const a = () => b;',
      "b.ts": 'import { a } from "./a.ts";\nexport const b = () => a;',
    });
    expect(result.status).toBe("FAIL");
    expect(result.message).toContain(`${src}a.ts -> ${src}b.ts`);
  });

  test("the same fixture passes when one side imports only types", () => {
    for (const typeImport of [
      'import type { A } from "./a.ts";',
      'import { type A } from "./a.ts";',
      'export type { A } from "./a.ts";',
    ]) {
      const result = check({
        "a.ts": 'import { b } from "./b.ts";\nexport type A = string;\nexport const a = b;',
        "b.ts": `${typeImport}\nexport const b = 1;`,
      });
      expect(result.status, typeImport).toBe("PASS");
    }
  });

  test("a dynamic import() closes a cycle", () => {
    const result = check({
      "a.ts": 'import { b } from "./b.ts";\nexport const a = b;',
      "b.ts": 'export const b = 1;\nexport const load = () => import("./a.ts");',
    });
    expect(result.status).toBe("FAIL");
  });

  test("a re-export through an index.ts barrel closes a cycle", () => {
    const result = check({
      "feature/index.ts": 'export { run } from "./run.ts";',
      "feature/run.ts": 'import { helper } from "../shared/helper.ts";\nexport const run = helper;',
      "shared/helper.ts": 'import { run } from "../feature";\nexport const helper = () => run;',
    });
    expect(result.status).toBe("FAIL");
    expect(result.message).toContain(
      `${src}feature/index.ts -> ${src}feature/run.ts -> ${src}shared/helper.ts`,
    );
  });

  test("an alias import counts like a relative one", () => {
    const result = check({
      "a.ts": 'import { b } from "@engine/b.ts";\nexport const a = b;',
      "b.ts": 'import { a } from "@engine/a.ts";\nexport const b = a;',
    });
    expect(result.status).toBe("FAIL");
  });

  test("an acyclic graph passes", () => {
    expect(
      check({
        "a.ts": 'import { b } from "./b.ts";\nexport const a = b;',
        "b.ts": 'import { c } from "./c.ts";\nexport const b = c;',
        "c.ts": "export const c = 1;",
      }).status,
    ).toBe("PASS");
  });
});

describe("findImportCycles", () => {
  test("lists every strongly connected component in import order from its smallest file", () => {
    const graph: ImportGraph = new Map([
      ["c.ts", ["a.ts"]],
      ["a.ts", ["b.ts"]],
      ["b.ts", ["c.ts"]],
      ["x.ts", ["y.ts"]],
      ["y.ts", ["x.ts"]],
      ["self.ts", ["self.ts"]],
      ["leaf.ts", []],
    ]);
    expect(findImportCycles(graph)).toEqual([
      ["a.ts", "b.ts", "c.ts"],
      ["self.ts"],
      ["x.ts", "y.ts"],
    ]);
  });

  test("shortestLoop walks back to its start inside the component", () => {
    const graph: ImportGraph = new Map([
      ["a.ts", ["b.ts", "d.ts"]],
      ["b.ts", ["c.ts"]],
      ["c.ts", ["a.ts"]],
      ["d.ts", ["a.ts"]],
    ]);
    expect(shortestLoop(graph, ["a.ts", "b.ts", "c.ts", "d.ts"], "a.ts")).toEqual(["a.ts", "d.ts"]);
    expect(shortestLoop(graph, ["a.ts", "b.ts", "c.ts", "d.ts"], "b.ts")).toEqual([
      "b.ts",
      "c.ts",
      "a.ts",
    ]);
  });
});

describe("describeUnlistedCycle", () => {
  const ring = Array.from({ length: 30 }, (_, i) => `f${String(i).padStart(2, "0")}.ts`);
  const graph: ImportGraph = new Map(
    ring.map((file, i) => [file, [ring[(i + 1) % ring.length]!, ...(i === 5 ? ["f00.ts"] : [])]]),
  );

  test("lists a short cycle in full", () => {
    expect(describeUnlistedCycle(graph, { cycle: ["a.ts", "b.ts"], added: ["b.ts"] })).toBe(
      "a.ts -> b.ts",
    );
  });

  test("names the new files of a long cycle and the shortest loop through the first one", () => {
    expect(describeUnlistedCycle(graph, { cycle: ring, added: ["f03.ts"] })).toBe(
      "cycle of 30 files starting at f00.ts; new in it: f03.ts; shortest loop: f03.ts -> f04.ts -> f05.ts -> f00.ts -> f01.ts -> f02.ts",
    );
    expect(describeUnlistedCycle(graph, { cycle: ring, added: [] })).toContain(
      "it joins cycles that are listed separately; shortest loop: f00.ts -> f01.ts",
    );
  });
});

describe("cycle allowlist only shrinks", () => {
  const listed = [
    ["a.ts", "b.ts", "c.ts"],
    ["x.ts", "y.ts"],
  ];

  test("listed and shrunk cycles pass, shrunk ones are reported", () => {
    const report = compareCycles(
      [
        ["a.ts", "b.ts"],
        ["x.ts", "y.ts"],
      ],
      listed,
    );
    expect(report).toEqual({ unlisted: [], shrunk: [["a.ts", "b.ts"]], stale: [] });
  });

  test("a new cycle and a cycle that grew past its line fail", () => {
    const report = compareCycles(
      [
        ["a.ts", "b.ts", "c.ts", "d.ts"],
        ["x.ts", "y.ts"],
        ["n.ts", "m.ts"],
      ],
      listed,
    );
    expect(report.unlisted).toEqual([
      { cycle: ["a.ts", "b.ts", "c.ts", "d.ts"], added: ["d.ts"] },
      { cycle: ["n.ts", "m.ts"], added: ["n.ts", "m.ts"] },
    ]);
  });

  test("two listed cycles that merge into one fail", () => {
    const report = compareCycles([["a.ts", "b.ts", "c.ts", "x.ts", "y.ts"]], listed);
    expect(report.unlisted).toEqual([
      { cycle: ["a.ts", "b.ts", "c.ts", "x.ts", "y.ts"], added: [] },
    ]);
    expect(report.stale).toEqual(listed);
  });

  test("a line whose cycle is gone is stale and fails the check", () => {
    const graph: ImportGraph = new Map([
      ["a.ts", ["b.ts"]],
      ["b.ts", ["a.ts"]],
    ]);
    const result = evaluateImportCycles(graph, "a.ts -> b.ts\nx.ts -> y.ts\n");
    expect(result.status).toBe("FAIL");
    expect(result.message).toContain("stale allowlist line");
    expect(result.message).toContain("x.ts -> y.ts");
    expect(evaluateImportCycles(graph, "# header\n\na.ts -> b.ts  # known\n").status).toBe("PASS");
  });

  test("a cycle added to the code without an allowlist line fails", () => {
    const graph: ImportGraph = new Map([
      ["a.ts", ["b.ts"]],
      ["b.ts", ["a.ts"]],
      ["n.ts", ["m.ts"]],
      ["m.ts", ["n.ts"]],
    ]);
    const result = evaluateImportCycles(graph, "a.ts -> b.ts\n");
    expect(result.status).toBe("FAIL");
    expect(result.message).toContain("new or grown: m.ts -> n.ts");
  });

  test("the baseline update drops fixed cycles, tightens shrunk ones and admits no new ones", () => {
    expect(
      shrinkCycleAllowlist(
        [
          ["a.ts", "b.ts"],
          ["n.ts", "m.ts"],
        ],
        listed,
      ),
    ).toEqual([["a.ts", "b.ts"]]);
  });

  test("parse and render round-trip one cycle per line", () => {
    const text = renderCycleAllowlist(
      ["Rule: x."],
      [
        ["x.ts", "y.ts"],
        ["a.ts", "b.ts", "c.ts"],
      ],
    );
    expect(text).toBe("# Rule: x.\n\na.ts -> b.ts -> c.ts\nx.ts -> y.ts\n");
    expect(parseCycleAllowlist(text)).toEqual([
      ["a.ts", "b.ts", "c.ts"],
      ["x.ts", "y.ts"],
    ]);
  });

  test("the committed allowlist never grows past the cycles it started with", () => {
    const lines = parseCycleAllowlist(readFileSync(join(REPO, IMPORT_CYCLES_ALLOWLIST), "utf8"));
    expect(lines.length).toBeLessThanOrEqual(BASELINE_CYCLES);
    expect(lines.flat().length).toBeLessThanOrEqual(BASELINE_FILES);
  });

  test("the committed allowlist holds one engine cycle per line", () => {
    const lines = parseCycleAllowlist(readFileSync(join(REPO, IMPORT_CYCLES_ALLOWLIST), "utf8"));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.length).toBeGreaterThan(0);
      for (const file of line) expect(file.startsWith(src), file).toBe(true);
      expect(new Set(line).size).toBe(line.length);
    }
  });
});
