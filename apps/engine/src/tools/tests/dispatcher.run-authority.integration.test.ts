import { describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import {
  actorId,
  fixture,
  tdb,
  useConversationRunAdmissionSetup,
} from "../../conversations/conversation-run-admission-fixtures.ts";
import {
  toolApprovals,
  users,
  workflowExecutionAuthorities,
  workflows,
  workflowVersions,
} from "../../db/schema/index.ts";
import { approvalCopy } from "../../http/routes/tool-approval-copy.ts";
import { buildApprovalDecisionHtml } from "../../http/routes/tool-approval-ui.ts";
import { writeSetupPreferences } from "../../identity/setup-preferences.ts";
import { callToolViaDispatcher } from "../../mcp/adapter.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { getTestNow } from "../../test-helpers/determinism/clock.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { carryApprovalsForward } from "../../workflows/authority-inheritance.ts";
import { previewWorkflowAuthority } from "../../workflows/execution-authorities.ts";
import { decryptPreview } from "../approval-portal.ts";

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

const WIDER_TARGET = "https://wider.example.invalid/submit";

async function widerVersion(f: Fixture): Promise<string> {
  const steps = (f.definition as { steps: Record<string, unknown>[] }).steps;
  const [version] = await tdb.db
    .insert(workflowVersions)
    .values({
      tenant_id: f.tenant.id,
      workflow_id: f.workflow.id,
      version: 2,
      dag: {
        ...f.definition,
        steps: [...steps, { id: "wider_send", kind: "request", method: "POST", url: WIDER_TARGET }],
      },
    })
    .returning();
  if (!version) throw new Error("missing wider version");
  await tdb.db
    .update(workflows)
    .set({ current_version_id: version.id })
    .where(and(eq(workflows.tenant_id, f.tenant.id), eq(workflows.id, f.workflow.id)));
  const carried = await carryApprovalsForward(tdb.db, {
    tenant_id: f.tenant.id,
    workflow_id: f.workflow.id,
    from_version_id: f.version.id,
    to_version_id: version.id,
    actor_id: null,
  });
  expect(carried.inherited).toHaveLength(0);
  expect(JSON.stringify(carried.growth.dev ?? [])).toContain(WIDER_TARGET);
  return version.id;
}

async function approvalPreview(tenantId: string, approvalId: string) {
  const [row] = await tdb.db
    .select()
    .from(toolApprovals)
    .where(and(eq(toolApprovals.tenant_id, tenantId), eq(toolApprovals.id, approvalId)));
  if (!row) throw new Error("missing approval");
  return { row, preview: decryptPreview(row) };
}

describe("bug #1739: a wider workflow version names its new write destination when it asks", () => {
  test("bug #1739: MCP run_workflow on a wider version asks, starts nothing and names the added write", async () => {
    const f = await fixture({ maxRuns: 4 });
    const principal = await operator(f);
    const widerId = await widerVersion(f);

    const result = await runOverMcp(f, principal);

    expect(asked(result.body)).toBe(true);
    expect(await f.rows()).toHaveLength(0);
    const change = result.body.authority_change as
      | {
          workflow_version_id: string;
          version: number;
          environment: string;
          growth: { kind: string; target: string | null; effect: string }[];
        }
      | undefined;
    expect(change?.workflow_version_id).toBe(widerId);
    expect(change?.version).toBe(2);
    expect(change?.environment).toBe("dev");
    expect(change?.growth).toContainEqual(
      expect.objectContaining({ kind: "new_target", target: WIDER_TARGET, effect: "write" }),
    );
  });

  test("bug #1739: the approval page of a wider version shows the added write instead of no comparison", async () => {
    const f = await fixture({ maxRuns: 4 });
    const principal = await operator(f);
    await widerVersion(f);

    const result = await runOverMcp(f, principal);
    const approvalId = result.body.tool_call_id as string;
    const { row, preview } = await approvalPreview(f.tenant.id, approvalId);

    for (const locale of ["en", "de"] as const) {
      const html = buildApprovalDecisionHtml(
        {
          approval_id: row.id,
          tenant_id: row.tenant_id,
          tool: row.tool,
          workflow_slug: null,
          surface: row.surface,
          execution_mode: row.execution_mode,
          expires_at: row.expires_at,
          state: "pending",
          preview,
        },
        "grant",
        { email: "approver@example.test" },
        "csrf",
        { locale, scheme: null },
      );
      expect(html).toContain("https://wider.example.invalid/submit");
      expect(html).not.toContain(approvalCopy(locale).changesHelp);
    }
  });

  test("an approval of the wider version itself removes the recorded difference", async () => {
    const f = await fixture({ maxRuns: 4 });
    const principal = await operator(f);
    const widerId = await widerVersion(f);
    const preview = await previewWorkflowAuthority(
      {
        tenant_id: f.tenant.id,
        workflow_id: f.workflow.id,
        workflow_version_id: widerId,
        execution_environment: "dev",
      },
      tdb.db,
    );
    await tdb.db.insert(workflowExecutionAuthorities).values({
      tenant_id: f.tenant.id,
      workflow_id: f.workflow.id,
      workflow_version_id: widerId,
      effect_manifest_digest: preview.digest,
      effect_manifest: { ...preview.manifest },
      execution_environment: "dev",
      target_constraints: {
        targets: preview.manifest.effects.flatMap((effect) =>
          effect.target ? [effect.target] : [],
        ),
      },
      valid_from: new Date(getTestNow() - 3_600_000),
      valid_until: new Date(getTestNow() + 3_600_000),
      max_runs: 4,
      created_by: actorId,
    });

    const result = await runOverMcp(f, principal, {
      expected_workflow_version_id: "00000000-0000-4000-8000-00000000beef",
    });

    expect(asked(result.body)).toBe(true);
    expect(result.body.authority_change).toBeUndefined();
    expect(await f.rows()).toHaveLength(0);
  });

  test("a version without recorded growth asks without inventing a difference", async () => {
    const f = await fixture();
    const principal = await operator(f);

    const result = await runOverMcp(f, principal);

    expect(asked(result.body)).toBe(true);
    expect(result.body.authority_change).toBeUndefined();
    const { preview } = await approvalPreview(f.tenant.id, result.body.tool_call_id as string);
    expect(preview?.action?.authority_change).toBeUndefined();
  });
});
