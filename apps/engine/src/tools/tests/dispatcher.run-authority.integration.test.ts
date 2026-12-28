import { describe, expect, test } from "bun:test";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import {
  fixture,
  tdb,
  useConversationRunAdmissionSetup,
} from "../../conversations/conversation-run-admission-fixtures.ts";
import { users } from "../../db/schema/index.ts";
import { writeSetupPreferences } from "../../identity/setup-preferences.ts";
import { callToolViaDispatcher } from "../../mcp/adapter.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";

useConversationRunAdmissionSetup();

const nextUserId = createDeterministicUuidFactory(0x1739);

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function operator(f: Fixture, askBeforeWriting?: boolean): Promise<ResolvedPrincipal> {
  const id = nextUserId();
  await tdb.db.insert(users).values({
    id,
    tenant_id: f.tenant.id,
    email: `operator-${id}@example.test`,
    role_id: await builtinRoleId(tdb.db, "admin"),
  });
  if (askBeforeWriting !== undefined)
    await writeSetupPreferences(
      tdb.db,
      { tenant_id: f.tenant.id, user_id: id },
      { ask_before_writing: askBeforeWriting },
    );
  return { provider: "test", kind: "user", id, tenant_id: f.tenant.id, roles: ["admin"] };
}

async function runOverMcp(
  f: Fixture,
  principal: ResolvedPrincipal,
  args: Record<string, unknown> = {},
) {
  const response = await callToolViaDispatcher({
    db: tdb.db,
    principal,
    mcpMode: "admin",
    readOnly: false,
    invocation: {
      surface: "mcp",
      name: "run_workflow",
      args: { workflow: f.workflow.slug, environment: "dev", input: {}, ...args },
    },
  });
  const text = (response.content as Array<{ type: string; text: string }>)[0]?.text ?? "{}";
  return { isError: response.isError === true, body: JSON.parse(text) as Record<string, unknown> };
}

function asked(body: Record<string, unknown>): boolean {
  return body.status === "needs_confirm" || typeof body.approval_url === "string";
}

describe("bug #1739: MCP run_workflow honours the workflow's approved execution authority", () => {
  test("bug #1739: an approved authority lets one MCP call start exactly one execution", async () => {
    const f = await fixture({ maxRuns: 2 });
    const principal = await operator(f);

    const result = await runOverMcp(f, principal);

    expect(asked(result.body)).toBe(false);
    expect(result.isError).toBe(false);
    const rows = await f.rows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.workflow_id).toBe(f.workflow.id);
    expect(JSON.stringify(result.body)).toContain(rows[0]?.id ?? "missing execution");
    expect(await f.reserved()).toBe(1);
  });

  test("an approved authority covers a write-free workflow over MCP", async () => {
    const f = await fixture({ maxRuns: 2, readLabel: true });
    const principal = await operator(f);

    const result = await runOverMcp(f, principal);

    expect(asked(result.body)).toBe(false);
    expect(result.isError).toBe(false);
    expect(await f.rows()).toHaveLength(1);
  });

  test("an approved authority also covers a person who chose to ask before writing", async () => {
    const f = await fixture({ maxRuns: 2 });
    const principal = await operator(f, true);

    const result = await runOverMcp(f, principal);

    expect(asked(result.body)).toBe(false);
    expect(await f.rows()).toHaveLength(1);
  });

  test("without an authority the MCP call still asks and starts nothing", async () => {
    const f = await fixture();
    const principal = await operator(f);

    const result = await runOverMcp(f, principal);

    expect(asked(result.body)).toBe(true);
    expect(await f.rows()).toHaveLength(0);
  });

  test("an expired authority does not cover the run", async () => {
    const f = await fixture({ maxRuns: 2, expired: true });
    const principal = await operator(f);

    const result = await runOverMcp(f, principal);

    expect(asked(result.body)).toBe(true);
    expect(await f.rows()).toHaveLength(0);
  });

  test("a run pinned to another version than the approved one still asks", async () => {
    const f = await fixture({ maxRuns: 2 });
    const principal = await operator(f);

    const result = await runOverMcp(f, principal, {
      expected_workflow_version_id: "00000000-0000-4000-8000-00000000beef",
    });

    expect(asked(result.body)).toBe(true);
    expect(await f.rows()).toHaveLength(0);
  });

  test("an authority for another environment does not cover a prod run", async () => {
    const f = await fixture({ maxRuns: 2 });
    const principal = await operator(f);

    const result = await runOverMcp(f, principal, { environment: "prod" });

    expect(asked(result.body)).toBe(true);
    expect(await f.rows()).toHaveLength(0);
  });
});
