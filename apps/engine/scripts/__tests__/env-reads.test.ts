import { describe, expect, test } from "bun:test";
import { envReadHits, evaluateEnvReads, isEnvReadScope } from "../audit/env-reads.ts";
import { parseSource } from "../audit/imports.ts";

const file = "apps/engine/src/workflows/service.ts";
const hits = (source: string) => envReadHits(parseSource(file, source));
const check = (source: string) =>
  evaluateEnvReads(hits(source).map((hit) => ({ ...hit, path: file })));

describe("env read check fixtures", () => {
  const forms: Array<[string, string]> = [
    ["process.env.X", "const a = process.env.DATABASE_URL;"],
    ["process.env[...]", 'const a = process.env["DATABASE_URL"];'],
    ["process.env[key]", "const key = 'X';\nconst a = process.env[key];"],
    ["destructuring", "const { DATABASE_URL } = process.env;"],
    ["Bun.env", "const a = Bun.env.DATABASE_URL;"],
    ["globalThis.process.env", "const a = globalThis.process.env.DATABASE_URL;"],
    ["globalThis.Bun.env", "const a = globalThis.Bun.env.DATABASE_URL;"],
    ["env from process", 'import { env } from "process";\nconst a = env.DATABASE_URL;'],
    ["env from node:process", 'import { env } from "node:process";\nconst a = env.DATABASE_URL;'],
    ["renamed env", 'import { env as vars } from "node:process";\nconst a = vars.X;'],
    ["default process import", 'import proc from "node:process";\nconst a = proc.env.X;'],
    ["namespace process import", 'import * as proc from "process";\nconst a = proc.env.X;'],
    ["env destructured from process", "const { env } = process;"],
    ["require('process').env", 'const a = require("node:process").env.X;'],
    ["env re-exported", 'export { env } from "node:process";'],
    ["write", 'process.env.X = "1";'],
  ];

  for (const [form, source] of forms) {
    test(`${form} fails the check`, () => {
      const result = check(source);
      expect(result.status).toBe("FAIL");
      expect(result.message).toContain(`${file}:`);
    });
  }

  test("a fixture with one line per form fails once on every line", () => {
    const fixture = [
      'import { env } from "process";',
      'import { env as vars } from "node:process";',
      "const a = process.env.X;",
      'const b = process.env["X"];',
      "const { X } = process.env;",
      "const c = Bun.env.X;",
      "const d = globalThis.process.env.X;",
    ];
    expect(hits(fixture.join("\n")).map((hit) => hit.line)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  test("code without environment reads passes", () => {
    const result = check(
      [
        'import { env } from "../env.ts";',
        'import type { env as T } from "node:process";',
        'import { argv } from "node:process";',
        "const a = env.DATABASE_URL;",
        "const b = config.env;",
        "const c = process.argv;",
        "const { cwd } = process;",
        "const d = { env: 1 }.env;",
      ].join("\n"),
    );
    expect(result.status).toBe("PASS");
  });
});

describe("isEnvReadScope", () => {
  test("covers engine production files", () => {
    expect(isEnvReadScope("apps/engine/src/workflows/service.ts")).toBe(true);
    expect(isEnvReadScope("apps/engine/src/http/routes/x.tsx")).toBe(true);
    expect(isEnvReadScope("apps/engine/src/environment.ts")).toBe(true);
    expect(isEnvReadScope("apps/engine/src/configuration/x.ts")).toBe(true);
  });

  test("exempts the config layer, tests, build scripts and other apps", () => {
    expect(isEnvReadScope("apps/engine/src/env.ts")).toBe(false);
    expect(isEnvReadScope("apps/engine/src/config/llm-env.ts")).toBe(false);
    expect(isEnvReadScope("apps/engine/src/config/__tests__/x.test.ts")).toBe(false);
    expect(isEnvReadScope("apps/engine/src/workflows/service.test.ts")).toBe(false);
    expect(isEnvReadScope("apps/engine/src/test-helpers/determinism/env.ts")).toBe(false);
    expect(isEnvReadScope("apps/engine/src/mcp/client/tests/fixtures/server.ts")).toBe(false);
    expect(isEnvReadScope("apps/engine/scripts/audit-invariants.ts")).toBe(false);
    expect(isEnvReadScope("apps/subkit/src/index.ts")).toBe(false);
    expect(isEnvReadScope("apps/engine/src/embed-types.d.ts")).toBe(false);
  });
});
