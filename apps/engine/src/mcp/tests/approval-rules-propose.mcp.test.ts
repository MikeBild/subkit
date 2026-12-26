import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { and, eq } from "drizzle-orm";
import { setConfigKey } from "../../config/loader.ts";
import { toolApprovals, users } from "../../db/schema/index.ts";
import { browserSessionHeaders } from "../../http/tests/setup.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { type McpTestSuite, startMcpTestSuite } from "./setup.ts";

const ROOT = resolve(import.meta.dir, "../../../../..");
const PROPOSAL_TOOL = "workspace_approval_change";

let suite: McpTestSuite;
let apiKey = "";
let connectorId = "";
let home = "";

beforeAll(async () => {
  suite = await startMcpTestSuite("approval-rules-propose");
  await setConfigKey("server.public_base_url", suite.http.baseUrl, { force: true });
  apiKey = (await suite.issueApiKey(["*", "mcp:admin"])).plaintext;
  home = await mkdtemp(join(tmpdir(), "subkit-propose-"));
  connectorId = (
    await suite.seedConnector({
      slug: "notes",
      display_name: "Notes",
      driver: "http",
      base_url: "https://notes.example.test/api",
    })
  ).id;
});

afterAll(async () => {
  await Promise.all([suite.cleanup(), rm(home, { recursive: true, force: true })]);
});

const bearer = (token: string) => ({
  authorization: `Bearer ${token}`,
  "content-type": "application/json",
});

async function send(path: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(`${suite.http.baseUrl}${path}`, {
    method: "PUT",
    headers,
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function read(path: string) {
  const res = await fetch(`${suite.http.baseUrl}${path}`, { headers: bearer(apiKey) });
  return (await res.json()) as Record<string, unknown>;
}

async function mcp(token: string, args: Record<string, unknown>) {
  const client = await suite.connectWithApiKey(token);
  try {
    const result = await client.callTool({
      name: "subkit_propose_approval_change",
      arguments: args,
    });
    const content = result.content as Array<{ type: string; text: string }>;
    return JSON.parse(content[0]?.text ?? "{}") as Record<string, unknown>;
  } finally {
    await client.close();
  }
}

async function cli(args: string[]) {
  const child = Bun.spawn(
    [
      process.execPath,
      "apps/subkit/src/index.ts",
      "settings",
      "approvals",
      "propose",
      ...args,
      "--engine-url",
      suite.http.baseUrl,
      "--api-key",
      apiKey,
    ],
    {
      cwd: ROOT,
      env: { ...testEnv, HOME: home, SUBKIT_HOME: home, NO_COLOR: "1", NO_UPDATE_CHECK: "1" },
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

async function proposals() {
  return suite.http.db
    .select({ id: toolApprovals.id, principal_id: toolApprovals.principal_id })
    .from(toolApprovals)
    .where(
      and(eq(toolApprovals.tenant_id, suite.http.tenantId), eq(toolApprovals.tool, PROPOSAL_TOOL)),
    );
}

const allowNotes = (revision: number, mode: "ask" | "allow" = "allow") => ({
  expected_tenant_id: suite.http.tenantId,
  revision,
  rules: [{ area: "http", connector_id: connectorId, operation: null, mode }],
  adopt: [],
});

test("AC-3: over HTTP with an API key a rule change is stored as a proposal and changes nothing", async () => {
  const before = await proposals();
  const answer = await send("/v1/workspace/approval-rules", bearer(apiKey), allowNotes(0));
  const approvalId = (answer.body.details as { approval_id: string }).approval_id;
  expect(answer.status).toBe(409);
  expect(answer.body).toMatchObject({
    code: "approval_required",
    details: {
      needs_confirm: true,
      approval_id: expect.any(String),
      approval_url: expect.stringContaining("http"),
      summary: "Rule for Notes: default → allow without asking",
      proposed_via: "http",
    },
  });
  expect(await read("/v1/workspace/approval-rules")).toMatchObject({ revision: 0, rules: [] });
  const after = await proposals();
  expect(after.length).toBe(before.length + 1);
  expect(after.map((p) => p.id)).toContain(approvalId);
});

test("AC-3: approval classes from an API key become a proposal too", async () => {
  const answer = await send("/v1/workspace/approval-classes", bearer(apiKey), {
    profile: "quick",
  });
  expect(answer.status).toBe(409);
  expect(answer.body).toMatchObject({
    code: "approval_required",
    details: { approval_url: expect.any(String), summary: expect.stringContaining("→") },
  });
  expect(await read("/v1/workspace/approval-classes")).toMatchObject({ profile: "standard" });
});

test("AC-3: MCP and the CLI show the approval link and change nothing", async () => {
  const viaMcp = await mcp(apiKey, {
    rules: { revision: 0, rules: allowNotes(0).rules },
  });
  const link = (viaMcp.details as { approval_url: string }).approval_url;
  expect(link).toContain("/v1/tool-approvals/decide");
  expect(viaMcp).toMatchObject({
    error_code: "approval_required",
    details: { approval_url: expect.any(String), proposed_via: "mcp" },
  });
  expect(String(viaMcp.message)).toContain(link);

  const file = join(home, "rules.json");
  await writeFile(file, JSON.stringify({ revision: 0, rules: allowNotes(0).rules }));
  const viaCli = await cli(["rules", file]);
  expect(viaCli.exitCode).toBe(3);
  expect(viaCli.stdout).toContain("Proposed, nothing changed yet");
  expect(viaCli.stdout).toMatch(/https?:\/\/\S+/);
  const json = await cli(["classes", "--set", "runs=allow", "--json"]);
  expect(json.exitCode).toBe(3);
  expect(JSON.parse(json.stdout)).toMatchObject({
    approval_required: true,
    approval_url: expect.any(String),
    summary: "runs: ask → allow without asking",
  });
  expect(await read("/v1/workspace/approval-rules")).toMatchObject({ revision: 0, rules: [] });
}, 60_000);

test("AC-7: invalid input is refused with the same code on every surface before a proposal is stored", async () => {
  const before = (await proposals()).length;
  const unknown = {
    ...allowNotes(0),
    rules: [
      {
        area: "http",
        connector_id: "99999999-9999-4999-8999-999999999999",
        operation: null,
        mode: "allow",
      },
    ],
  };
  const http = await send("/v1/workspace/approval-rules", bearer(apiKey), unknown);
  expect(http.status).toBe(422);
  expect(http.body).toMatchObject({ code: "unprocessable", message: "Unknown approval target" });
  expect(await mcp(apiKey, { rules: { revision: 0, rules: unknown.rules } })).toMatchObject({
    error_code: "unprocessable",
    message: "Unknown approval target",
  });
  const file = join(home, "unknown.json");
  await writeFile(file, JSON.stringify({ revision: 0, rules: unknown.rules }));
  const viaCli = await cli(["rules", file, "--json"]);
  expect(viaCli).toMatchObject({ stderr: "" });
  expect(viaCli.exitCode).not.toBe(0);
  expect(JSON.parse(viaCli.stdout)).toMatchObject({
    code: "unprocessable",
    error: "Unknown approval target",
  });
  const badMode = await send("/v1/workspace/approval-classes", bearer(apiKey), {
    classes: { runs: "sometimes" },
  });
  expect(badMode.status).toBe(400);
  expect(await mcp(apiKey, { classes: { classes: { runs: "sometimes" } } })).toMatchObject({
    error_code: "bad_request",
  });
  expect((await proposals()).length).toBe(before);
}, 60_000);

test("AC-6: a proposal against a stale revision is refused like PUT", async () => {
  const stale = await send("/v1/workspace/approval-rules", bearer(apiKey), allowNotes(5));
  expect(stale.status).toBe(409);
  expect(stale.body).toMatchObject({ code: "conflict" });
});

test("edge: tightening a rule still needs the browser confirmation", async () => {
  const cockpit = await browserSessionHeaders(suite.http, suite.http.userId);
  const applied = await send("/v1/workspace/approval-rules", cockpit, allowNotes(0));
  expect(applied.status).toBe(200);
  expect(applied.body).toMatchObject({ revision: 1 });
  const tighten = await send("/v1/workspace/approval-rules", bearer(apiKey), allowNotes(1, "ask"));
  expect(tighten.status).toBe(409);
  expect(tighten.body).toMatchObject({
    code: "approval_required",
    details: { summary: "Rule for Notes: allow without asking → ask" },
  });
  expect(await read("/v1/workspace/approval-rules")).toMatchObject({
    revision: 1,
    rules: [{ mode: "allow" }],
  });
});

test("AC-8: a member gets the same refusal for proposing on HTTP and MCP", async () => {
  const [member] = await suite.http.db
    .insert(users)
    .values({
      tenant_id: suite.http.tenantId,
      email: "member@approval-propose.test",
      display_name: "Member",
      role_id: await builtinRoleId(suite.http.db, "member"),
    })
    .returning({ id: users.id });
  if (!member) throw new Error("member fixture missing");
  const key = (await suite.issueApiKeyForTenant(suite.http.tenantId, member.id, ["*", "mcp:admin"]))
    .plaintext;
  const refusal = { code: "forbidden", message: "permission_denied:rbac:write" };
  const rules = await send("/v1/workspace/approval-rules", bearer(key), allowNotes(1));
  expect(rules.status).toBe(403);
  expect(rules.body).toMatchObject(refusal);
  const classes = await send("/v1/workspace/approval-classes", bearer(key), { profile: "quick" });
  expect(classes.status).toBe(403);
  expect(classes.body).toMatchObject(refusal);
  expect(await mcp(key, { classes: { profile: "quick" } })).toMatchObject({
    error_code: refusal.code,
    message: refusal.message,
  });
});
