import { afterEach, beforeEach, expect, test } from "bun:test";
import { AUDIT_SOURCE_HEADER } from "@shared/audit-source.ts";
import { runCommand } from "citty";
import { aiCommand } from "./ai.ts";

const WORKSPACE = "00000000-0000-4000-8000-000000000002";

let previousFetch: typeof globalThis.fetch;
let previousOut: typeof process.stdout.write;
let output = "";
let seen: Array<{
  method: string;
  path: string;
  search: string;
  headers: Headers;
  body: unknown;
}> = [];

beforeEach(() => {
  previousFetch = globalThis.fetch;
  previousOut = process.stdout.write.bind(process.stdout);
  output = "";
  seen = [];
  process.env.SUBKIT_ENGINE_URL = "http://engine.test";
  process.env.SUBKIT_API_KEY = "wf_live_test_key";
  process.env.SUBKIT_TENANT = WORKSPACE;
  globalThis.fetch = (async (input, init) => {
    const url = new URL(String(input));
    seen.push({
      method: init?.method ?? "GET",
      path: url.pathname,
      search: url.search,
      headers: new Headers(init?.headers),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return new Response(
      JSON.stringify({
        path: "llm.connection_policy",
        value: { allowlist: [{ group: "direct" }] },
        meta: {
          scope: "tenant",
          source: "tenant",
          kind: "object",
          sensitive: false,
          requiresRestart: false,
        },
      }),
      { headers: { "content-type": "application/json" } },
    );
  }) as typeof globalThis.fetch;
  process.stdout.write = ((chunk: string | Uint8Array) => {
    output += String(chunk);
    return true;
  }) as typeof process.stdout.write;
});

afterEach(() => {
  globalThis.fetch = previousFetch;
  process.stdout.write = previousOut;
  delete process.env.SUBKIT_ENGINE_URL;
  delete process.env.SUBKIT_API_KEY;
  delete process.env.SUBKIT_TENANT;
});

test("ai policy get reads the active workspace rather than the global setting", async () => {
  await runCommand(aiCommand, { rawArgs: ["policy", "get", "--json"] });

  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({
    method: "GET",
    path: "/v1/settings/llm.connection_policy",
    search: `?tenant=${WORKSPACE}`,
  });
  expect(seen[0]?.headers.get("x-subkit-tenant")).toBe(WORKSPACE);
  expect(JSON.parse(output)).toMatchObject({
    value: { allowlist: [{ group: "direct" }] },
  });
});

test("ai policy set writes only the active workspace and marks the audit source", async () => {
  await runCommand(aiCommand, {
    rawArgs: ["policy", "set", '{"gateway_id":"conn-gateway"}', "--json"],
  });

  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({
    method: "PUT",
    path: "/v1/settings/llm.connection_policy",
    search: `?tenant=${WORKSPACE}`,
    body: { value: { gateway_id: "conn-gateway" } },
  });
  expect(seen[0]?.headers.get("x-subkit-tenant")).toBe(WORKSPACE);
  expect(seen[0]?.headers.get(AUDIT_SOURCE_HEADER)).toBe("sk_cli");
});

test("ai policy commands refuse to fall back to an engine-wide setting", async () => {
  delete process.env.SUBKIT_TENANT;

  await expect(runCommand(aiCommand, { rawArgs: ["policy", "get"] })).rejects.toThrow(
    "Select a workspace first",
  );
  expect(seen).toHaveLength(0);
});
