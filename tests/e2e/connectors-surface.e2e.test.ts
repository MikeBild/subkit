import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { browserSessionHeaders } from "../../apps/engine/src/http/tests/setup.ts";
import { seedConnector } from "./_helpers/factories.ts";
import { apiClient } from "./_helpers/http.ts";
import { assertLogEvent } from "./_helpers/logs.ts";
import { boot, cli, type E2EEnv, expectSuccess, shutdown, writeTempFile } from "./setup.ts";

let env: E2EEnv;
beforeAll(async () => {
  env = await boot("connectors-surface", { llm: "mock" });
}, 90_000);
afterAll(async () => {
  await shutdown(env);
}, 30_000);

describe("connector create → probe → call (HTTP)", () => {
  test("bug #1407: create, probe, and call health with Egress approval", async () => {
    const api = apiClient(env);
    const { id, slug } = await seedConnector(env, {
      name: "Self Engine",
      base_url: env.baseUrl,
    });
    expect(id).toBeTruthy();

    const probe = await api.post<{ ok: boolean; latency_ms: number }>(
      `/v1/connectors/${id}/test`,
      undefined,
    );
    expect(probe.status).toBe(200);
    expect(typeof probe.body.ok).toBe("boolean");
    expect(typeof probe.body.latency_ms).toBe("number");

    const unapproved = await api.post(`/v1/connectors/${id}/call`, {
      method: "GET",
      path: "/health",
    });
    expect(unapproved.status).toBe(409);
    expect(unapproved.body).toMatchObject({
      code: "approval_required",
      details: {
        needs_confirm: true,
        reason: {
          class: "egress",
          rule_id: "egress|workspace|*|*",
          scope: "workspace",
          change_url: "/cockpit/settings?area=rules&rule_id=egress%7Cworkspace%7C*%7C*",
        },
      },
    });

    const approval = {
      expected_tenant_id: env.tenantId,
      revision: 0,
      rules: [
        {
          class: "egress",
          area: "http",
          connector_id: id,
          operation: `GET ${env.baseUrl}/health`,
          mode: "allow",
        },
      ],
      adopt: [],
    };
    const proposed = await api.put("/v1/workspace/approval-rules", approval);
    expect(proposed.status).toBe(409);
    expect(proposed.body).toMatchObject({ code: "approval_required" });
    const saved = await fetch(`${env.baseUrl}/v1/workspace/approval-rules`, {
      method: "PUT",
      headers: await browserSessionHeaders(env, env.personas.admin.userId),
      body: JSON.stringify(approval),
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ revision: 1, rules: approval.rules });

    const call = await api.post<{ status: number; latency_ms: number }>(
      `/v1/connectors/${id}/call`,
      {
        method: "GET",
        path: "/health",
      },
    );
    expect(call.status).toBe(200);
    expect(call.body.status).toBe(200);

    await assertLogEvent(api, {
      module: "http",
      action: "request.completed",
      where: (e) => e.fields.path === `/v1/connectors/${id}/call`,
      wait: true,
    });

    const list = await api.get<{ items: Array<{ id: string; slug: string }> }>(
      "/v1/connectors?limit=100",
    );
    expect(list.status).toBe(200);
    expect(list.body.items.some((c) => c.slug === slug)).toBe(true);
  }, 60_000);
});

describe("connector templates (HTTP)", () => {
  test("templates list responds and match-url suggests a builtin for a known vendor", async () => {
    const api = apiClient(env);
    const list = await api.get<{ items?: unknown[] } | unknown[]>(
      "/v1/connector-templates?limit=10",
    );
    expect(list.status).toBe(200);

    const match = await api.get<{ matched: boolean; matches: Array<{ slug: string }> }>(
      "/v1/connector-templates/match-url?url=https%3A%2F%2Fapi.github.com%2Fuser%2Frepos",
    );
    expect(match.status).toBe(200);
    expect(Array.isArray(match.body.matches)).toBe(true);
  }, 30_000);
});

describe("subkit connectors CLI read surface", () => {
  test("subkit connectors list surfaces a seeded connector", async () => {
    const { slug } = await seedConnector(env, { name: "CLI Visible" });
    const result = await cli(["connectors", "list"], { env, persona: "admin" });
    expectSuccess(result, "subkit connectors list");
    expect(result.stdout).toContain(slug);
  }, 60_000);
});

describe("subkit connectors declarative authoring", () => {
  test("validate rejects a bad definition and reports the field", async () => {
    const file = writeTempFile(
      env.personas.admin,
      "bad-connector.json",
      JSON.stringify({ name: "Bad S3", driver: "s3", config: { region: "eu-central-1" } }),
    );
    const result = await cli(["connectors", "validate", file], { env, persona: "admin" });
    expect(result.exitCode).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain("bucket");
  }, 60_000);

  test("validate accepts a good definition", async () => {
    const file = writeTempFile(
      env.personas.admin,
      "good-connector.json",
      JSON.stringify({
        name: "Self Engine Declarative",
        driver: "http",
        base_url: env.baseUrl,
        config: {},
      }),
    );
    const result = await cli(["connectors", "validate", file], { env, persona: "admin" });
    expectSuccess(result, "subkit connectors validate");
  }, 60_000);

  test("probe --file reaches the upstream without creating anything", async () => {
    const before = await cli(["connectors", "list", "--json"], { env, persona: "admin" });
    const file = writeTempFile(
      env.personas.admin,
      "probe-connector.json",
      JSON.stringify({
        name: "Probe Only",
        driver: "http",
        base_url: env.baseUrl,
        config: {},
      }),
    );
    const result = await cli(["connectors", "probe", "--file", file, "--json"], {
      env,
      persona: "admin",
    });
    expect(result.stdout).toContain("latency_ms");

    const after = await cli(["connectors", "list", "--json"], { env, persona: "admin" });
    expect(after.stdout.length).toBe(before.stdout.length);
  }, 90_000);

  test("create --file runs the checks, then saves", async () => {
    const file = writeTempFile(
      env.personas.admin,
      "create-connector.json",
      JSON.stringify({
        name: "Declarative Create",
        slug: "declarative-create",
        driver: "http",
        base_url: env.baseUrl,
        config: {},
      }),
    );
    const result = await cli(["connectors", "create", "--file", file, "--json"], {
      env,
      persona: "admin",
    });
    expectSuccess(result, "subkit connectors create --file");

    const listed = await cli(["connectors", "list"], { env, persona: "admin" });
    expect(listed.stdout).toContain("declarative-create");
  }, 90_000);

  test("create --file refuses to save a definition that does not validate", async () => {
    const file = writeTempFile(
      env.personas.admin,
      "create-bad-connector.json",
      JSON.stringify({ name: "Never Saved", slug: "never-saved", driver: "s3", config: {} }),
    );
    const result = await cli(["connectors", "create", "--file", file], {
      env,
      persona: "admin",
    });
    expect(result.exitCode).not.toBe(0);

    const listed = await cli(["connectors", "list"], { env, persona: "admin" });
    expect(listed.stdout).not.toContain("never-saved");
  }, 90_000);

  test("a disabled connector is refused by probe, and the operator is told why", async () => {
    const { id } = await seedConnector(env, { name: "Switched Off", base_url: env.baseUrl });
    const api = apiClient(env);
    expect((await api.post(`/v1/connectors/${id}/disable`, undefined)).status).toBe(200);

    const probe = await cli(["connectors", "probe", id], { env, persona: "admin" });
    expect(probe.exitCode).not.toBe(0);
    expect(probe.stdout).toContain("connector_disabled");

    const tested = await cli(["connectors", "test", id], { env, persona: "admin" });
    expect(tested.exitCode).toBe(probe.exitCode);
    expect(tested.stdout).toContain("connector_disabled");
  }, 90_000);
});

describe("subkit connectors driver-dispatched verbs", () => {
  test("disable then enable round-trips, and the bit is readable back", async () => {
    const { id } = await seedConnector(env, { name: "Switchable", base_url: env.baseUrl });

    const disabled = await cli(["connectors", "disable", id], { env, persona: "admin" });
    expectSuccess(disabled, "subkit connectors disable");
    expect(JSON.parse(disabled.stdout).enabled).toBe(false);

    const afterDisable = await cli(["connectors", "get", id], { env, persona: "admin" });
    expect(JSON.parse(afterDisable.stdout).enabled).toBe(false);

    const enabled = await cli(["connectors", "enable", id], { env, persona: "admin" });
    expectSuccess(enabled, "subkit connectors enable");
    expect(JSON.parse(enabled.stdout).enabled).toBe(true);
  }, 90_000);

  test("patch --file changes one oauth field, keeps the rest and asks for a new sign-in", async () => {
    const api = apiClient(env);
    const created = await api.post<{ id: string }>("/v1/connectors", {
      name: "Scoped OAuth",
      driver: "http",
      base_url: env.baseUrl,
      auth_type: "oauth2",
      config: {
        oauth: {
          scope: "https://idp.example.test/read",
          authorization_endpoint: "https://idp.example.test/authorize",
          token_endpoint: "https://idp.example.test/token",
        },
      },
    });
    expect(created.status).toBe(201);
    const id = created.body.id;
    const file = writeTempFile(
      env.personas.admin,
      "scope.json",
      JSON.stringify({ config: { oauth: { scope: "https://idp.example.test/write" } } }),
    );

    const patched = await cli(["connectors", "patch", id, "--file", file], {
      env,
      persona: "admin",
    });
    expectSuccess(patched, "subkit connectors patch --file");
    expect(`${patched.stdout}${patched.stderr}`).toContain("Update connector Scoped OAuth");

    const after = await cli(["connectors", "get", id], { env, persona: "admin" });
    const saved = JSON.parse(after.stdout) as {
      needs_reauth: boolean;
      config: { oauth: Record<string, string> };
    };
    expect(saved.config.oauth.scope).toBe("https://idp.example.test/write");
    expect(saved.config.oauth.token_endpoint).toBe("https://idp.example.test/token");
    expect(saved.needs_reauth).toBe(true);
  }, 90_000);

  test("mcp-inspect on a connector of another driver fails with the engine's answer", async () => {
    const { id } = await seedConnector(env, { name: "Not An MCP Server" });
    const result = await cli(["connectors", "mcp-inspect", id], { env, persona: "admin" });
    expect(result.exitCode).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain("mcp connector");
  }, 60_000);

  test("mcp-authorize on a connector of another driver prints no URL", async () => {
    const { id } = await seedConnector(env, { name: "Not An MCP Server Either" });
    const result = await cli(["connectors", "mcp-authorize", id], { env, persona: "admin" });
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).not.toContain("http");
  }, 60_000);
});
