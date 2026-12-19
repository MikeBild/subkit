import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  buildAffectedGraph,
  buildReverseGraph,
  colocatedTests,
  diffArgs,
  dockerStatus,
  isTestFile,
  parseAffectedArgs,
  parseTsconfigPaths,
  partitionRunnable,
  pathVariants,
  referencesSource,
  runPool,
  selectAffected,
  sourceReferenceKey,
  summarize,
} from "../audit/import-graph.ts";

const ROOT = parseTsconfigPaths(
  "",
  `{
    // comments are allowed in tsconfig
    "compilerOptions": { "paths": { "@engine/*": ["./apps/engine/src/*"], "@shared/*": ["./packages/shared/src/*"], "bad": "x", "@exact": ["./packages/exact/index.ts"] } }
  }`,
);
const COCKPIT = parseTsconfigPaths(
  "apps/cockpit",
  JSON.stringify({
    compilerOptions: {
      paths: {
        "@/*": ["./src/*"],
        "@engine/http/llms/*": ["../../apps/engine/src/http/llms/*"],
        "@engine/*": ["./missing/*", "../../apps/engine/src/*"],
        "@multi/*.js": ["./multi/*.ts"],
      },
    },
  }),
);
const SCOPES = [ROOT, COCKPIT];

const FILES: Record<string, string> = {
  "apps/engine/src/a/service.ts": `import { x } from "./core.ts";`,
  "apps/engine/src/a/core.ts": `export const x = 1;`,
  "apps/engine/src/a/core.test.ts": `import { x } from "./core";`,
  "apps/engine/src/a/tests/service.int.test.ts": `import "../service.ts";`,
  "apps/engine/src/a/tests/other.test.ts": `import { s } from "@engine/a/service.ts";`,
  "apps/engine/src/b/index.ts": `export * from "../a/service";`,
  "apps/engine/src/b/deep.test.ts": `import "../b";`,
  "apps/cockpit/src/page.tsx": `import "@engine/http/llms/catalog.ts"; import "@/lib/util";`,
  "apps/cockpit/src/lib/util.ts": `export const u = 1;`,
  "apps/cockpit/src/page.test.tsx": `import "./page";`,
  "apps/engine/src/http/llms/catalog.ts": `export const c = 1;`,
  "packages/shared/src/s.spec.ts": `import "@shared/gone"; import "zod";`,
};

const exists = (p: string) => p in FILES;
const readText = (p: string) => FILES[p] ?? null;
const files = [...Object.keys(FILES), "apps/engine/src/unreadable.test.ts"];
const testFiles = files.filter(isTestFile);
const reverse = buildReverseGraph(files, readText, SCOPES, exists);
const select = (changed: string[], depth = 2) =>
  selectAffected({ changed, testFiles, reverse, depth });

describe("parseTsconfigPaths", () => {
  test("reads string targets and skips malformed entries", () => {
    expect(ROOT.rules.map((r) => r.pattern)).toEqual(["@engine/*", "@shared/*", "@exact"]);
    expect(parseTsconfigPaths("", "{}").rules).toEqual([]);
    expect(parseTsconfigPaths("", "not json").rules).toEqual([]);
  });
});

describe("buildReverseGraph", () => {
  test("resolves relative, alias, directory-index and nearest-scope imports", () => {
    expect([...(reverse.get("apps/engine/src/a/core.ts") ?? [])].sort()).toEqual([
      "apps/engine/src/a/core.test.ts",
      "apps/engine/src/a/service.ts",
    ]);
    expect([...(reverse.get("apps/engine/src/a/service.ts") ?? [])].sort()).toEqual([
      "apps/engine/src/a/tests/other.test.ts",
      "apps/engine/src/a/tests/service.int.test.ts",
      "apps/engine/src/b/index.ts",
    ]);
    expect([...(reverse.get("apps/engine/src/b/index.ts") ?? [])]).toEqual([
      "apps/engine/src/b/deep.test.ts",
    ]);
    expect([...(reverse.get("apps/engine/src/http/llms/catalog.ts") ?? [])]).toEqual([
      "apps/cockpit/src/page.tsx",
    ]);
    expect(reverse.has("apps/cockpit/src/lib/util.ts")).toBe(true);
    expect(reverse.has("packages/shared/src/gone")).toBe(true);
    expect(reverse.has("zod")).toBe(true);
  });

  test("picks the first existing alias target, the exact pattern and suffix patterns", () => {
    const graph = buildReverseGraph(
      ["apps/cockpit/src/x.ts", "apps/other/y.ts", "z.ts"],
      (p) =>
        p === "apps/cockpit/src/x.ts"
          ? `import "@engine/a/core"; import "@multi/m.js"; import "@multi/.j";`
          : p === "z.ts"
            ? `import "@exact"; import "@nope/x";`
            : `import "@shared/s.spec.ts";`,
      SCOPES,
      exists,
    );
    expect(graph.has("apps/engine/src/a/core.ts")).toBe(true);
    expect(graph.has("apps/cockpit/multi/m.ts")).toBe(true);
    expect(graph.has("@multi/.j")).toBe(true);
    expect(graph.has("packages/exact/index.ts")).toBe(true);
    expect(graph.has("@nope/x")).toBe(true);
    expect(graph.has("packages/shared/src/s.spec.ts")).toBe(true);
  });

  test("leaves non-relative imports untouched without a scope", () => {
    const graph = buildReverseGraph(["a.ts"], () => `import "@engine/x";`, [COCKPIT], exists);
    expect(graph.has("@engine/x")).toBe(true);
  });
});

describe("pathVariants", () => {
  test("adds the extensionless path and the directory of an index module", () => {
    expect(pathVariants("a/b/index.ts")).toEqual(["a/b/index.ts", "a/b/index", "a/b"]);
    expect(pathVariants("a/c.tsx")).toEqual(["a/c.tsx", "a/c"]);
    expect(pathVariants("a/d.json")).toEqual(["a/d.json"]);
  });
});

describe("colocatedTests", () => {
  test("matches stem-prefixed tests next to the module and in tests dirs", () => {
    expect(colocatedTests("apps/engine/src/a/service.ts", testFiles)).toEqual([
      "apps/engine/src/a/tests/service.int.test.ts",
    ]);
    expect(colocatedTests("apps/engine/src/a/core.ts", testFiles)).toEqual([
      "apps/engine/src/a/core.test.ts",
    ]);
  });
});

describe("selectAffected", () => {
  test("selects changed tests, colocated tests and importers up to the depth", () => {
    const result = select(["apps/engine/src/a/core.ts"]);
    expect(result.tests).toEqual([
      "apps/engine/src/a/core.test.ts",
      "apps/engine/src/a/tests/other.test.ts",
      "apps/engine/src/a/tests/service.int.test.ts",
    ]);
    expect(result.reasons.get("apps/engine/src/a/core.test.ts")).toBe(
      "colocated with apps/engine/src/a/core.ts",
    );
    expect(result.reasons.get("apps/engine/src/a/tests/other.test.ts")).toBe(
      "imports apps/engine/src/a/core.ts (depth 2)",
    );
  });

  test("depth bounds the transitive walk", () => {
    expect(select(["apps/engine/src/a/core.ts"], 1).tests).toEqual([
      "apps/engine/src/a/core.test.ts",
    ]);
    expect(select(["apps/engine/src/a/core.ts"], 3).tests).toContain(
      "apps/engine/src/b/deep.test.ts",
    );
    expect(select(["apps/engine/src/a/service.ts"], 0).tests).toEqual([
      "apps/engine/src/a/tests/service.int.test.ts",
    ]);
  });

  test("an unbounded walk reaches every transitive importer", () => {
    expect(select(["apps/engine/src/a/core.ts"], Number.POSITIVE_INFINITY).tests).toContain(
      "apps/engine/src/b/deep.test.ts",
    );
  });

  test("keeps changed test files, drops deleted ones and finds importers of deleted modules", () => {
    expect(select(["packages/shared/src/s.spec.ts", "gone.test.ts"]).tests).toEqual([
      "packages/shared/src/s.spec.ts",
    ]);
    expect(select(["packages/shared/src/gone.ts"]).tests).toEqual([
      "packages/shared/src/s.spec.ts",
    ]);
    expect(select(["apps/engine/src/b/index.ts"]).tests).toEqual([
      "apps/engine/src/b/deep.test.ts",
    ]);
  });

  test("follows cockpit aliases into engine modules", () => {
    expect(select(["apps/engine/src/http/llms/catalog.ts"]).tests).toEqual([
      "apps/cockpit/src/page.test.tsx",
    ]);
    expect(select(["apps/cockpit/src/lib/util.ts"]).tests).toEqual([
      "apps/cockpit/src/page.test.tsx",
    ]);
  });

  test("every selected test is a known test file and a deeper walk never selects less", () => {
    const paths = fc.constantFrom(...files, "packages/shared/src/gone.ts", "x/unknown.ts");
    fc.assert(
      fc.property(fc.array(paths, { maxLength: 6 }), fc.nat(4), (changed, depth) => {
        const shallow = select(changed, depth).tests;
        const deep = new Set(select(changed, depth + 1).tests);
        return (
          shallow.every((t) => testFiles.includes(t) && deep.has(t)) &&
          shallow.join() === [...new Set(shallow)].sort().join()
        );
      }),
      { seed: 20261106, numRuns: 200 },
    );
  });
});

describe("runPool", () => {
  test("keeps order and never exceeds the worker count", async () => {
    let active = 0;
    let peak = 0;
    const out = await runPool([5, 1, 3, 2, 4], 2, async (n) => {
      active += 1;
      peak = Math.max(peak, active);
      await Bun.sleep(n);
      active -= 1;
      return n * 10;
    });
    expect(out).toEqual([50, 10, 30, 20, 40]);
    expect(peak).toBe(2);
    expect(await runPool([], 4, async (n: number) => n)).toEqual([]);
  });
});

describe("parseAffectedArgs", () => {
  test("defaults to the full dependency graph, four workers and the working tree", () => {
    expect(parseAffectedArgs([], {})).toEqual({
      list: false,
      depth: null,
      workers: 4,
      range: null,
    });
  });

  test("reads options, the range and SUBKIT_TEST_WORKERS", () => {
    expect(
      parseAffectedArgs(["--list", "--depth", "0", "main..HEAD"], {
        SUBKIT_TEST_WORKERS: "2",
      }),
    ).toEqual({ list: true, depth: 0, workers: 2, range: "main..HEAD" });
    expect(parseAffectedArgs(["--workers", "8"], {})).toEqual({
      list: false,
      depth: null,
      workers: 8,
      range: null,
    });
  });

  test("rejects bad input", () => {
    expect(parseAffectedArgs(["--depth", "-1"], {})).toEqual({
      error: "--depth needs a non-negative integer",
    });
    expect(parseAffectedArgs(["--workers", "0"], {})).toEqual({
      error: "--workers needs a positive integer",
    });
    expect(parseAffectedArgs(["--depth"], {})).toEqual({
      error: "--depth needs a non-negative integer",
    });
    expect(parseAffectedArgs(["--nope"], {})).toEqual({
      error: "unknown option: --nope",
    });
    expect(parseAffectedArgs(["a", "b"], {})).toEqual({
      error: "unexpected argument: b",
    });
    expect(parseAffectedArgs([], { SUBKIT_TEST_WORKERS: "x" })).toEqual({
      error: "SUBKIT_TEST_WORKERS must be a positive integer",
    });
  });
});

describe("diffArgs and summarize", () => {
  test("diffs against HEAD or the given range", () => {
    expect(diffArgs(null)).toEqual(["diff", "--name-only", "HEAD"]);
    expect(diffArgs("main..HEAD")).toEqual(["diff", "--name-only", "main..HEAD"]);
  });

  test("counts failures and lists them", () => {
    expect(
      summarize([
        { file: "a.test.ts", exitCode: 0, output: "" },
        { file: "b.test.ts", exitCode: 1, output: "boom" },
      ]),
    ).toEqual({
      text: "1 passed, 1 failed\n  FAIL b.test.ts (exit 1)",
      failed: 1,
    });
  });
});

describe("source-text references", () => {
  test("a test that reads a changed module as text is selected", () => {
    const selection = selectAffected({
      changed: ["apps/engine/src/execution/steps/request/dispatch.ts"],
      testFiles: [
        "apps/engine/src/execution/tests/telemetry.test.ts",
        "apps/engine/src/other.test.ts",
      ],
      reverse: new Map(),
      depth: 1,
      testText: (test) =>
        test.endsWith("telemetry.test.ts")
          ? 'const SRC = join(import.meta.dir, "..", "steps", "request", "dispatch.ts");'
          : 'import { x } from "./other.ts";',
    });
    expect(selection.tests).toEqual(["apps/engine/src/execution/tests/telemetry.test.ts"]);
  });

  test("an index module is matched by its folder, not by every index.ts", () => {
    expect(sourceReferenceKey("apps/engine/src/conversations/loop/index.ts")).toBe("loop/index.ts");
    expect(
      referencesSource('read("../loop/index.ts")', "apps/engine/src/conversations/loop/index.ts"),
    ).toBe(true);
    expect(
      referencesSource(
        'read("../persistence/index.ts")',
        "apps/engine/src/conversations/loop/index.ts",
      ),
    ).toBe(false);
  });

  test("a bare word without a path delimiter does not match", () => {
    expect(referencesSource("dispatch.ts handles retries", "apps/x/dispatch.ts")).toBe(false);
    expect(referencesSource('join(dir, "x", "dispatch.ts")', "apps/x/dispatch.ts")).toBe(true);
  });
});

describe("bug #1550: basename-only text matches do not select tests", () => {
  const CHANGED = "apps/engine/src/conversations/types.ts";

  test("a test that names another module with the same basename is not selected", () => {
    const selection = selectAffected({
      changed: [CHANGED],
      testFiles: [
        "apps/engine/src/execution/tests/run.test.ts",
        "apps/engine/src/conversations/tests/loop.test.ts",
        "apps/engine/src/conversations/tests/schema.test.ts",
        "apps/engine/src/conversations/tests/alias.test.ts",
        "apps/engine/src/other/tests/segments.test.ts",
        "apps/engine/src/other/tests/unrelated.test.ts",
      ],
      reverse: new Map([
        [
          "apps/engine/src/conversations/types.ts",
          new Set(["apps/engine/src/conversations/tests/loop.test.ts"]),
        ],
      ]),
      depth: 1,
      testText: (test) =>
        ({
          "apps/engine/src/execution/tests/run.test.ts":
            'import type { Run } from "../types.ts";\nconst t = "types.ts";',
          "apps/engine/src/conversations/tests/loop.test.ts": 'import { x } from "../types.ts";',
          "apps/engine/src/conversations/tests/schema.test.ts":
            'const SRC = readFileSync(join(import.meta.dir, "../types.ts"), "utf8");',
          "apps/engine/src/conversations/tests/alias.test.ts":
            'const SRC = Bun.file("apps/engine/src/conversations/types.ts");',
          "apps/engine/src/other/tests/segments.test.ts":
            'join(import.meta.dir, "..", "..", "conversations", "types.ts")',
          "apps/engine/src/other/tests/unrelated.test.ts":
            'import { y } from "@engine/execution/types.ts";',
        })[test] ?? "",
    });
    expect(selection.tests).toEqual([
      "apps/engine/src/conversations/tests/alias.test.ts",
      "apps/engine/src/conversations/tests/loop.test.ts",
      "apps/engine/src/conversations/tests/schema.test.ts",
      "apps/engine/src/other/tests/segments.test.ts",
    ]);
    expect(selection.reasons.get("apps/engine/src/conversations/tests/loop.test.ts")).toBe(
      `imports ${CHANGED} (depth 1)`,
    );
  });

  test("a relative path literal counts only when it resolves to the changed module", () => {
    const testPath = "apps/engine/src/conversations/tests/x.test.ts";
    expect(referencesSource('"../types.ts"', CHANGED, testPath)).toBe(true);
    expect(referencesSource('"./types.ts"', CHANGED, testPath)).toBe(false);
    expect(referencesSource('"../../execution/types.ts"', CHANGED, testPath)).toBe(false);
    expect(referencesSource('"../../conversations/types.ts"', CHANGED, testPath)).toBe(true);
    expect(referencesSource('"types.ts"', CHANGED, testPath)).toBe(false);
    expect(referencesSource('"/types.ts"', CHANGED, testPath)).toBe(false);
  });

  test("a path literal ending in the module's folder and name still matches", () => {
    expect(referencesSource('"@engine/conversations/types.ts"', CHANGED)).toBe(true);
    expect(referencesSource("`apps/engine/src/conversations/types.ts`", CHANGED)).toBe(true);
    expect(referencesSource('"@engine/execution/types.ts"', CHANGED)).toBe(false);
    expect(referencesSource('"conversations", "types.ts"', CHANGED)).toBe(true);
    expect(referencesSource('"src/conversations", "types.ts"', CHANGED)).toBe(true);
    expect(referencesSource('"execution", "types.ts"', CHANGED)).toBe(false);
  });

  test("a full path literal in a list is matched even when a later literal ends in the same name", () => {
    const prompts = "apps/engine/src/conversations/agent/prompts.ts";
    const evalTest = "apps/engine/eval/tests/gate-store.test.ts";
    expect(
      referencesSource(
        `[\n  "${prompts}",\n  "apps/engine/src/llm/base-prompts.ts",\n]`,
        prompts,
        evalTest,
      ),
    ).toBe(true);
    const i18n = "apps/desktop/src/shared/i18n.ts";
    expect(
      referencesSource(`["${i18n}", "apps/web/src/x.ts", "apps/clipper/src/i18n.ts"]`, i18n),
    ).toBe(true);
    const attention = "apps/engine/src/operator/attention.ts";
    expect(
      referencesSource(
        `new Set([\n  "${attention}",\n  "apps/engine/src/operator/pair-approval-attention.ts",\n])`,
        attention,
      ),
    ).toBe(true);
    expect(
      referencesSource(`["apps/clipper/src/i18n.ts", "apps/engine/src/llm/base-i18n.ts"]`, i18n),
    ).toBe(false);
    expect(
      referencesSource('"src", "conversations", "types.ts", "execution/types.ts"', CHANGED),
    ).toBe(true);
  });

  test("a list-ending literal in another folder does not borrow an earlier list item as a segment", () => {
    expect(
      referencesSource('["apps/engine/src/llm/conversations", "execution/types.ts"]', CHANGED),
    ).toBe(false);
  });
});

describe("bug #1550: Docker-only tests under SKIP_DOCKER", () => {
  const TESTS = [
    "apps/engine/src/a.test.ts",
    "tests/docker/_harness.test.ts",
    "tests/docker/ollama-capabilities.docker.test.ts",
  ];

  test("SKIP_DOCKER=1 skips Docker-only tests with a reason", () => {
    expect(partitionRunnable(TESTS, () => dockerStatus({ SKIP_DOCKER: "1" }, () => true))).toEqual({
      run: ["apps/engine/src/a.test.ts", "tests/docker/_harness.test.ts"],
      skipped: [
        {
          file: "tests/docker/ollama-capabilities.docker.test.ts",
          reason: "needs Docker and SKIP_DOCKER=1 is set",
        },
      ],
    });
  });

  test("with Docker available every selected test runs", () => {
    expect(partitionRunnable(TESTS, () => dockerStatus({}, () => true))).toEqual({
      run: TESTS,
      skipped: [],
    });
    expect(partitionRunnable(TESTS, () => dockerStatus({ SKIP_DOCKER: "0" }, () => true))).toEqual({
      run: TESTS,
      skipped: [],
    });
  });
});

describe("bug #1582: type-only imports do not propagate the affected-test selection", () => {
  const GRAPH_FILES: Record<string, string> = {
    "apps/engine/src/config/schema.ts": "export const schema = 1; export type Schema = number;",
    "packages/cli-core/src/engine-api/openapi.d.ts": "export interface paths {}",
    "apps/engine/src/runtime-user.ts": 'import { schema } from "./config/schema.ts";',
    "apps/engine/src/mixed-user.ts": 'import { schema, type Schema } from "./config/schema.ts";',
    "apps/engine/src/side-effect-user.ts": 'import "./config/schema.ts";',
    "apps/engine/src/dynamic-user.ts": 'export const load = () => import("./config/schema.ts");',
    "apps/engine/src/reexport-user.ts": 'export { schema } from "./config/schema.ts";',
    "apps/engine/src/type-user.ts": 'import type { Schema } from "./config/schema.ts";',
    "apps/engine/src/inline-type-user.ts": 'import { type Schema } from "./config/schema.ts";',
    "apps/engine/src/type-reexport-user.ts": 'export type { Schema } from "./config/schema.ts";',
    "apps/engine/src/type-query-user.ts": 'export type S = import("./config/schema.ts").Schema;',
    "apps/engine/src/client.ts":
      'import type { paths } from "@cli-core/engine-api/openapi.d.ts"; export const c = 1;',
    "apps/engine/src/declaration-user.ts":
      'import { paths } from "../../../packages/cli-core/src/engine-api/openapi.d.ts";',
    "apps/engine/src/runtime-user.test.ts": 'import "./runtime-user.ts";',
    "apps/engine/src/mixed-user.test.ts": 'import "./mixed-user.ts";',
    "apps/engine/src/side-effect-user.test.ts": 'import "./side-effect-user.ts";',
    "apps/engine/src/dynamic-user.test.ts": 'import "./dynamic-user.ts";',
    "apps/engine/src/reexport-user.test.ts": 'import "./reexport-user.ts";',
    "apps/engine/src/type-user.test.ts": 'import "./type-user.ts";',
    "apps/engine/src/inline-type-user.test.ts": 'import "./inline-type-user.ts";',
    "apps/engine/src/type-reexport-user.test.ts": 'import "./type-reexport-user.ts";',
    "apps/engine/src/type-query-user.test.ts": 'import "./type-query-user.ts";',
    "apps/engine/src/client.test.ts": 'import "./client.ts";',
    "apps/engine/src/declaration-user.test.ts": 'import "./declaration-user.ts";',
    "tests/docker/ollama-capabilities.docker.test.ts": 'import "../../apps/engine/src/client.ts";',
  };
  const scopes = [
    parseTsconfigPaths(
      "",
      JSON.stringify({
        compilerOptions: { paths: { "@cli-core/*": ["./packages/cli-core/src/*"] } },
      }),
    ),
  ];
  const graphFiles = Object.keys(GRAPH_FILES);
  const graphExists = (p: string) => p in GRAPH_FILES;
  const graph = buildAffectedGraph(graphFiles, (p) => GRAPH_FILES[p] ?? null, scopes, graphExists);
  const affected = (changed: string[], depth: number) =>
    selectAffected({
      changed,
      testFiles: graphFiles.filter(isTestFile),
      reverse: graph,
      depth,
    }).tests;

  test("a change to a shared module selects only its runtime dependents", () => {
    expect(affected(["apps/engine/src/config/schema.ts"], 3)).toEqual([
      "apps/engine/src/dynamic-user.test.ts",
      "apps/engine/src/mixed-user.test.ts",
      "apps/engine/src/reexport-user.test.ts",
      "apps/engine/src/runtime-user.test.ts",
      "apps/engine/src/side-effect-user.test.ts",
    ]);
  });

  test("a change to a .d.ts file reaches no importer, so no Docker-only test either", () => {
    expect(affected(["packages/cli-core/src/engine-api/openapi.d.ts"], 3)).toEqual([]);
  });

  test("a runtime change below the type-only edge still selects its importers", () => {
    expect(affected(["apps/engine/src/client.ts"], 2)).toEqual([
      "apps/engine/src/client.test.ts",
      "tests/docker/ollama-capabilities.docker.test.ts",
    ]);
  });

  test("the audit graph still keeps type-only edges when asked for them", () => {
    const full = buildReverseGraph(graphFiles, (p) => GRAPH_FILES[p] ?? null, scopes, graphExists);
    expect([...(full.get("apps/engine/src/config/schema.ts") ?? [])]).toContain(
      "apps/engine/src/type-user.ts",
    );
    expect([...(full.get("packages/cli-core/src/engine-api/openapi.d.ts") ?? [])]).toEqual([
      "apps/engine/src/client.ts",
      "apps/engine/src/declaration-user.ts",
    ]);
  });
});

describe("bug #1582: Docker-only tests are skipped with a reason when Docker is not available", () => {
  const TESTS = [
    "apps/engine/src/a.test.ts",
    "apps/engine/src/connectors/drivers/tests/docker-host-refusal.test.ts",
    "tests/docker/ollama-capabilities.docker.test.ts",
  ];

  test("without SKIP_DOCKER a failed Docker probe skips Docker-only tests with its reason", () => {
    expect(partitionRunnable(TESTS, () => dockerStatus({}, () => false))).toEqual({
      run: [
        "apps/engine/src/a.test.ts",
        "apps/engine/src/connectors/drivers/tests/docker-host-refusal.test.ts",
      ],
      skipped: [
        {
          file: "tests/docker/ollama-capabilities.docker.test.ts",
          reason: "needs Docker and `docker info` failed, so Docker is not available",
        },
      ],
    });
  });

  test("SKIP_DOCKER=1 wins without probing Docker", () => {
    let probes = 0;
    const status = dockerStatus({ SKIP_DOCKER: "1" }, () => {
      probes += 1;
      return true;
    });
    expect(status).toEqual({ kind: "unavailable", reason: "SKIP_DOCKER=1 is set" });
    expect(probes).toBe(0);
  });

  test("Docker is probed only when a Docker-only test is selected, and at most once", () => {
    let probes = 0;
    const probe = () => {
      probes += 1;
      return dockerStatus({}, () => false);
    };
    expect(partitionRunnable(["apps/engine/src/a.test.ts"], probe).skipped).toEqual([]);
    expect(probes).toBe(0);
    partitionRunnable([...TESTS, "tests/docker/bootstrap.docker.test.ts"], probe);
    expect(probes).toBe(1);
  });
});

describe("bug #1550: a file a test resolves from its own folder or an ancestor folder", () => {
  test("a sibling name resolved from the test's folder selects the test", () => {
    const watchdog = "scripts/lib/owned-process-watchdog.ts";
    const logTest = "scripts/lib/bounded-output-log.test.ts";
    expect(
      referencesSource('resolve(import.meta.dir, "owned-process-watchdog.ts")', watchdog, logTest),
    ).toBe(true);
    const storedSpec = "apps/engine/src/workflows/stored-spec.ts";
    const boundary = "apps/engine/src/workflows/read-projections.boundary.test.ts";
    expect(
      referencesSource('readFileSync(join(workflowDir, "stored-spec.ts"))', storedSpec, boundary),
    ).toBe(true);
    expect(
      referencesSource(
        '"stored-spec.ts"',
        storedSpec,
        "apps/engine/src/execution/read-projections.boundary.test.ts",
      ),
    ).toBe(false);
  });

  test("an ancestor folder counts only when it is the nearest one that holds the file", () => {
    const stdlib = "apps/engine/src/sandboxes/quickjs/stdlib/stdlib.d.ts";
    const globals = "apps/engine/src/sandboxes/quickjs/stdlib/tests/sandbox-globals.test.ts";
    const env = "apps/engine/src/env.ts";
    const parity = "apps/engine/src/config/__tests__/retired-env-parity.test.ts";
    const files = new Set([stdlib, env, "apps/engine/src/execution/run/env.ts"]);
    const exists = (path: string) => files.has(path);
    expect(referencesSource('join(STDLIB_DIR, "stdlib.d.ts")', stdlib, globals, exists)).toBe(true);
    expect(referencesSource('join(SRC_ROOT, "env.ts")', env, parity, exists)).toBe(true);
    expect(
      referencesSource(
        '"env.ts"',
        env,
        "apps/engine/src/execution/run/tests/runner.test.ts",
        exists,
      ),
    ).toBe(false);
    expect(
      referencesSource('"env.ts"', env, "apps/engine/scripts/__tests__/env-audit.test.ts", exists),
    ).toBe(false);
    expect(referencesSource('join(SRC_ROOT, "env.ts")', env, parity)).toBe(false);
    expect(referencesSource('"/env.ts"', env, parity, exists)).toBe(false);
  });

  test("selectAffected passes the file check to the text scan", () => {
    const env = "apps/engine/src/env.ts";
    const parity = "apps/engine/src/config/__tests__/retired-env-parity.test.ts";
    const other = "apps/engine/src/execution/run/tests/runner.test.ts";
    const files = new Set([env, "apps/engine/src/execution/run/env.ts"]);
    const selection = selectAffected({
      changed: [env],
      testFiles: [parity, other],
      reverse: new Map(),
      depth: 1,
      testText: () => 'readFileSync(join(SRC_ROOT, "env.ts"), "utf8")',
      exists: (path) => files.has(path),
    });
    expect(selection.tests).toEqual([parity]);
    expect(selection.reasons.get(parity)).toBe(`reads ${env} as text`);
  });
});
