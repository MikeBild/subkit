import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { PROFILE_MODES } from "@shared/approval-classes.ts";
import { generateAccessToken } from "../../auth/oauth/tokens.ts";
import { setConfigKey } from "../../config/loader.ts";
import { mcpOauthAccessTokens, mcpOauthClients, users } from "../../db/schema/index.ts";
import { browserSessionHeaders } from "../../http/tests/setup.ts";
import { changeApprovalClasses } from "../../identity/persistence/approval-classes.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { getTestNow } from "../../test-helpers/determinism/clock.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { type McpTestSuite, startMcpTestSuite } from "./setup.ts";

const ROOT = resolve(import.meta.dir, "../../../../..");

let suite: McpTestSuite;
let apiKey = "";
let oauthToken = "";
let connectorId = "";
const OPERATION = "POST https://notes.example.test/api/notes";

beforeAll(async () => {
  suite = await startMcpTestSuite("approval-rules-read");
  await setConfigKey("server.public_base_url", suite.http.baseUrl, { force: true });
  apiKey = (await suite.issueApiKey(["*", "mcp:admin"])).plaintext;
  const clientId = "approval-rules-read-client";
  const scope = "mcp:read mcp:admin";
  await suite.http.db.insert(mcpOauthClients).values({ client_id: clientId, scope });
  const token = generateAccessToken();
  await suite.http.db.insert(mcpOauthAccessTokens).values({
    tenant_id: suite.http.tenantId,
    client_id: clientId,
    user_id: suite.http.userId,
    prefix: token.prefix,
    token_sha256: token.hash,
    scope,
    resource: `${suite.http.baseUrl}/mcp`,
    expires_at: new Date(getTestNow() + 10 * 60_000),
  });
  oauthToken = token.plaintext;
  connectorId = (
    await suite.seedConnector({
      slug: "notes",
      display_name: "Notes",
      driver: "http",
      base_url: "https://notes.example.test/api",
    })
  ).id;
  const cockpit = await browserSessionHeaders(suite.http, suite.http.userId);
  const saved = await fetch(`${suite.http.baseUrl}/v1/workspace/approval-rules`, {
    method: "PUT",
    headers: cockpit,
    body: JSON.stringify({
      expected_tenant_id: suite.http.tenantId,
      revision: 0,
      rules: [
        { area: "http", connector_id: connectorId, operation: null, mode: "allow" },
        { area: "http", connector_id: connectorId, operation: OPERATION, mode: "ask" },
        { class: "egress", area: "workspace", connector_id: null, operation: null, mode: "allow" },
      ],
      adopt: [connectorId],
    }),
  });
  expect(saved.status).toBe(200);
  await changeApprovalClasses(suite.http.db, {
    tenant_id: suite.http.tenantId,
    next: PROFILE_MODES.quick,
    actor_id: suite.http.userId,
  });
});

afterAll(async () => {
  await suite.cleanup();
});

async function http(path: string, headers: Record<string, string>) {
  const res = await fetch(`${suite.http.baseUrl}${path}`, { headers });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function mcp(token: string, args: Record<string, unknown>) {
  const client = await suite.connectWithApiKey(token);
  try {
    const result = await client.callTool({ name: "subkit_approval_rules", arguments: args });
    const content = result.content as Array<{ type: string; text: string }>;
    return JSON.parse(content[0]?.text ?? "{}") as Record<string, unknown>;
  } finally {
    await client.close();
  }
}

async function cli(args: string[], key = apiKey) {
  const child = Bun.spawn(
    [
      process.execPath,
      "apps/subkit/src/index.ts",
      "settings",
      "approvals",
      ...args,
      "--engine-url",
      suite.http.baseUrl,
      "--api-key",
      key,
      "--json",
    ],
    {
      cwd: ROOT,
      env: { ...testEnv, NO_COLOR: "1", NO_UPDATE_CHECK: "1", SUBKIT_HOME: "/tmp/subkit-pr8" },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

test("AC-1: the Cockpit, HTTP with an API key or MCP OAuth token, MCP and the CLI read the same rules and classes", async () => {
  const cockpit = await browserSessionHeaders(suite.http, suite.http.userId);
  const rules = await http("/v1/workspace/approval-rules", cockpit);
  const classes = await http("/v1/workspace/approval-classes", cockpit);
  expect(rules.status).toBe(200);
  expect(classes.status).toBe(200);
  expect(rules.body).toMatchObject({ revision: 1 });
  expect(classes.body).toMatchObject({ profile: "quick" });

  for (const token of [apiKey, oauthToken]) {
    expect(await http("/v1/workspace/approval-rules", bearer(token))).toEqual(rules);
    expect(await http("/v1/workspace/approval-classes", bearer(token))).toEqual(classes);
  }

  for (const token of [apiKey, oauthToken]) {
    expect(await mcp(token, {})).toEqual({ rules: rules.body, classes: classes.body });
  }

  const cliRules = await cli(["rules"]);
  expect(cliRules).toMatchObject({ exitCode: 0, stderr: "" });
  expect(JSON.parse(cliRules.stdout)).toEqual(rules.body);
  const cliClasses = await cli(["classes"]);
  expect(cliClasses).toMatchObject({ exitCode: 0, stderr: "" });
  expect(JSON.parse(cliClasses.stdout)).toEqual(classes.body);
}, 60_000);

test("AC-2: the effective rule for one target names the deciding row and level on every surface", async () => {
  const query = `connector_id=${connectorId}&operation=${encodeURIComponent("POST /notes")}`;
  const effective = await http(`/v1/workspace/approval-rules/effective?${query}`, bearer(apiKey));
  expect(effective.status).toBe(200);
  expect(effective.body).toMatchObject({
    revision: 1,
    target: { area: "http", connector_id: connectorId, operation: OPERATION },
    operational: {
      decided_by: "rule",
      mode: "ask",
      level: "action",
      rule: { area: "http", connector_id: connectorId, operation: OPERATION, mode: "ask" },
    },
    egress: { decided_by: "rule", mode: "allow", level: "workspace" },
  });
  const other = await http(
    `/v1/workspace/approval-rules/effective?connector_id=${connectorId}&operation=${encodeURIComponent("GET /notes")}`,
    bearer(apiKey),
  );
  expect(other.body).toMatchObject({
    operational: { decided_by: "rule", mode: "allow", level: "connector" },
  });

  const cockpit = await browserSessionHeaders(suite.http, suite.http.userId);
  expect(await http(`/v1/workspace/approval-rules/effective?${query}`, cockpit)).toEqual(effective);
  const read = await mcp(oauthToken, { connector_id: connectorId, operation: "POST /notes" });
  expect(read.effective).toEqual(effective.body);
  const viaCli = await cli(["effective", "--connector", connectorId, "--operation", "POST /notes"]);
  expect(viaCli).toMatchObject({ exitCode: 0, stderr: "" });
  expect(JSON.parse(viaCli.stdout)).toEqual(effective.body);
}, 60_000);

test("AC-2: an unknown target is refused with 422 on HTTP and MCP", async () => {
  const unknown = "99999999-9999-4999-8999-999999999999";
  const res = await http(
    `/v1/workspace/approval-rules/effective?connector_id=${unknown}`,
    bearer(apiKey),
  );
  expect(res.status).toBe(422);
  expect(res.body).toMatchObject({ code: "unprocessable" });
  expect(await mcp(apiKey, { connector_id: unknown })).toMatchObject({
    error_code: "unprocessable",
  });
});

test("AC-8: a member gets the same refusal for reading on HTTP, MCP and the CLI", async () => {
  const [memberUser] = await suite.http.db
    .insert(users)
    .values({
      tenant_id: suite.http.tenantId,
      email: "member@approval-rules.test",
      display_name: "Member",
      role_id: await builtinRoleId(suite.http.db, "member"),
    })
    .returning({ id: users.id });
  if (!memberUser) throw new Error("member fixture missing");
  const key = (
    await suite.issueApiKeyForTenant(suite.http.tenantId, memberUser.id, ["*", "mcp:admin"])
  ).plaintext;
  const refusal = { code: "forbidden", message: "permission_denied:rbac:write" };
  for (const path of [
    "/v1/workspace/approval-rules",
    "/v1/workspace/approval-classes",
    `/v1/workspace/approval-rules/effective?connector_id=${connectorId}`,
  ]) {
    const res = await http(path, bearer(key));
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject(refusal);
  }
  expect(await mcp(key, {})).toMatchObject({ error_code: refusal.code, message: refusal.message });
  expect(await mcp(key, { connector_id: connectorId })).toMatchObject({
    error_code: refusal.code,
    message: refusal.message,
  });
  const viaCli = await cli(["rules"], key);
  expect(viaCli.exitCode).not.toBe(0);
  expect(JSON.parse(viaCli.stdout)).toMatchObject({ error: refusal.message, code: refusal.code });
});
