import { describe, expect, test } from "bun:test";
import {
  buildAffectedGraph,
  buildReverseGraph,
  dockerStatus,
  isTestFile,
  parseTsconfigPaths,
  partitionRunnable,
  selectAffected,
} from "../audit/import-graph.ts";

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
