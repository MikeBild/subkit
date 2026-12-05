import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { auditLog } from "../../db/schema/audit.ts";
import { discoveryArtifacts } from "../../db/schema/discovery.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import {
  listCapabilityGaps,
  recordGapCandidate,
  rejectDiscoveryArtifact,
  resolveCapabilityGap,
  toCapabilityGapView,
} from "../service.ts";

function draftOf(view: { draft: unknown } | null | undefined): Record<string, unknown> {
  if (!view) throw new Error("gap not recorded");
  return view.draft as Record<string, unknown>;
}

const skip = testEnv.REQUIRES_PG === "0";

let testDb: TestDb;
let tenantId: string;

beforeAll(async () => {
  if (skip) return;
  testDb = await createTestDb("cap-gaps");
  tenantId = (await seedTenant(testDb.db, { slug: "cap-gaps", display_name: "Capability Gaps" }))
    .id;
}, 60_000);

afterAll(async () => {
  if (!skip && testDb?.cleanup) await testDb.cleanup();
}, 30_000);

describe.skipIf(skip)("discovery/capability-gaps", () => {
  test("records a first gap as a proposed capability_gap artifact", async () => {
    const view = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-1",
        requested: "Refund a Stripe payment for a customer",
        missing_capability: "connector.stripe.refunds",
        suggested_kind: "connector",
      },
      testDb.db,
    );
    expect(view).not.toBeNull();
    expect(view!.kind).toBe("capability_gap");
    expect(view!.status).toBe("proposed");
    const draft = view!.draft as Record<string, unknown>;
    expect(draft.missing_capability).toBe("connector.stripe.refunds");
    expect(draft.occurrences).toBe(1);
    expect(draft.suggested_kind).toBe("connector");
    expect(typeof draft.fingerprint).toBe("string");
    expect(view!.evidence.file_ids).toEqual([]);
    expect(view!.evidence.excerpts).toEqual([]);
  });

  test("the same capability dedups and bumps the occurrence counter", async () => {
    const before = await listCapabilityGaps({ tenant_id: tenantId }, testDb.db);
    const beforeCount = before.length;

    const view = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-2",
        requested: "Issue a refund on Stripe",
        missing_capability: "connector.stripe.refunds",
      },
      testDb.db,
    );
    expect(view).not.toBeNull();
    expect((view!.draft as Record<string, unknown>).occurrences).toBe(2);

    const after = await listCapabilityGaps({ tenant_id: tenantId }, testDb.db);
    expect(after.length).toBe(beforeCount);
  });

  test("a distinct capability creates a separate row", async () => {
    const view = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-3",
        requested: "Post a message to a Slack channel",
        missing_capability: "connector.slack.chat",
      },
      testDb.db,
    );
    expect(view).not.toBeNull();
    expect((view!.draft as Record<string, unknown>).occurrences).toBe(1);

    const rows = await testDb.db
      .select()
      .from(discoveryArtifacts)
      .where(
        and(
          eq(discoveryArtifacts.tenant_id, tenantId),
          eq(discoveryArtifacts.kind, "capability_gap"),
        ),
      );
    expect(rows.length).toBe(2);
  });

  test("a registered tool hidden on this surface records no gap, also under an invented name", async () => {
    const before = await listCapabilityGaps({ tenant_id: tenantId }, testDb.db);
    for (const missing_capability of ["tool.remember_for_me", "tool.save_my_note"]) {
      const view = await recordGapCandidate(
        {
          tenant_id: tenantId,
          conversation_id: "conv-mcp",
          requested: "Save a personal note over MCP",
          missing_capability,
        },
        testDb.db,
      );
      expect(view).toBeNull();
    }
    const after = await listCapabilityGaps({ tenant_id: tenantId }, testDb.db);
    expect(after.length).toBe(before.length);
    expect(
      after.some((gap) =>
        String((gap.draft as Record<string, unknown>).missing_capability).includes("note"),
      ),
    ).toBe(false);
  });

  test("listCapabilityGaps is demand-ranked (most-requested first)", async () => {
    const gaps = await listCapabilityGaps({ tenant_id: tenantId }, testDb.db);
    expect(gaps.length).toBe(2);
    expect((gaps[0]!.draft as Record<string, unknown>).missing_capability).toBe(
      "connector.stripe.refunds",
    );
    expect((gaps[0]!.draft as Record<string, unknown>).occurrences).toBe(2);
  });

  test("recording a gap writes an audit entry", async () => {
    const audits = await testDb.db
      .select()
      .from(auditLog)
      .where(
        and(eq(auditLog.tenant_id, tenantId), eq(auditLog.action, "discovery.artifact_proposed")),
      );
    expect(audits.length).toBeGreaterThanOrEqual(2);
    const meta = audits.map((a) => a.metadata as Record<string, unknown> | null);
    expect(meta.some((m) => m?.kind === "capability_gap")).toBe(true);
  });

  test("a blank dedup key is rejected (no row written)", async () => {
    const view = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: null,
        requested: "   ",
        missing_capability: null,
      },
      testDb.db,
    );
    expect(view).toBeNull();
  });

  test("resolving an open gap records the note, the resolved state and an audit entry", async () => {
    const gap = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-resolve",
        requested: "Switch from connector to workflow authoring",
        missing_capability: "surface.authoring_mode_switch",
      },
      testDb.db,
    );
    if (!gap) throw new Error("gap not recorded");
    expect(toCapabilityGapView(gap).state).toBe("open");

    const resolved = await resolveCapabilityGap(
      { tenant_id: tenantId, artifact_id: gap.id, note: "Mode switch shipped." },
      testDb.db,
    );
    if (!resolved) throw new Error("gap not resolved");
    const view = toCapabilityGapView(resolved);
    expect(view.status).toBe("superseded");
    expect(view.state).toBe("resolved");
    expect(view.resolution?.note).toBe("Mode switch shipped.");
    expect(view.occurrences).toBe(1);

    const audits = await testDb.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(and(eq(auditLog.tenant_id, tenantId), eq(auditLog.resource_id, gap.id)));
    expect(audits.map((a) => a.action)).toContain("discovery.artifact_superseded");

    const open = await listCapabilityGaps({ tenant_id: tenantId, status: "proposed" }, testDb.db);
    expect(open.some((g) => g.id === gap.id)).toBe(false);
    const again = await resolveCapabilityGap(
      { tenant_id: tenantId, artifact_id: gap.id, note: "twice" },
      testDb.db,
    );
    expect(again).toBeNull();
  });

  test("declined gaps and other artifact kinds cannot be resolved", async () => {
    const gap = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-decline",
        requested: "Delete another conversation",
        missing_capability: "surface.conversation.delete.other",
      },
      testDb.db,
    );
    if (!gap) throw new Error("gap not recorded");
    await rejectDiscoveryArtifact(
      { tenant_id: tenantId, artifact_id: gap.id, actor_id: null, reason: "by design" },
      testDb.db,
    );
    const resolved = await resolveCapabilityGap(
      { tenant_id: tenantId, artifact_id: gap.id, note: "n/a" },
      testDb.db,
    );
    expect(resolved).toBeNull();
    const [row] = await testDb.db
      .select({
        status: discoveryArtifacts.status,
        rejection_reason: discoveryArtifacts.rejection_reason,
      })
      .from(discoveryArtifacts)
      .where(eq(discoveryArtifacts.id, gap.id));
    expect(row?.status).toBe("rejected");
    expect(row?.rejection_reason).toBe("by design");
  });

  test("reworded names of the same open gap merge into the first row", async () => {
    const first = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-approve",
        requested: "First wording of the missing approval",
        missing_capability: "tool.task_run_approval",
      },
      testDb.db,
    );
    if (!first) throw new Error("gap not recorded");
    for (const missing_capability of [
      "tool.approve_task_run",
      "surface.task_run.approval.unsupported",
    ]) {
      const merged = await recordGapCandidate(
        {
          tenant_id: tenantId,
          conversation_id: "conv-approve",
          requested: `Another wording for ${missing_capability}`,
          missing_capability,
        },
        testDb.db,
      );
      expect(merged?.id).toBe(first.id);
    }
    const [row] = await testDb.db
      .select()
      .from(discoveryArtifacts)
      .where(eq(discoveryArtifacts.id, first.id));
    const draft = row?.draft as Record<string, unknown>;
    expect(draft.occurrences).toBe(3);
    expect(draft.requested).toBe("First wording of the missing approval");
    expect(draft.missing_capability).toBe("tool.task_run_approval");
  });

  test("an accepted gap still absorbs repeats, a resolved one does not", async () => {
    const gap = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-accept",
        requested: "Export invoices",
        missing_capability: "tool.export_invoices",
      },
      testDb.db,
    );
    if (!gap) throw new Error("gap not recorded");
    await testDb.db
      .update(discoveryArtifacts)
      .set({ status: "approved" })
      .where(eq(discoveryArtifacts.id, gap.id));
    const repeat = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-accept",
        requested: "Export the invoices",
        missing_capability: "tool.invoice_export",
      },
      testDb.db,
    );
    expect(repeat?.id).toBe(gap.id);
    await resolveCapabilityGap(
      { tenant_id: tenantId, artifact_id: gap.id, note: "Export shipped." },
      testDb.db,
    );
    const fresh = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-accept",
        requested: "Export invoices again",
        missing_capability: "tool.export_invoices",
      },
      testDb.db,
    );
    expect(fresh?.id).not.toBe(gap.id);
    expect(draftOf(fresh).occurrences).toBe(1);
  });

  test("an open gap recorded under the earlier fingerprint still merges", async () => {
    const gap = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-legacy",
        requested: "Rotate a webhook secret",
        missing_capability: "tool.rotate_webhook_secret",
      },
      testDb.db,
    );
    if (!gap) throw new Error("gap not recorded");
    const legacyFingerprint = createHash("sha256")
      .update(`${tenantId}:tool.rotate_webhook_secret`)
      .digest("hex")
      .slice(0, 32);
    await testDb.db
      .update(discoveryArtifacts)
      .set({ draft: { ...(gap.draft as Record<string, unknown>), fingerprint: legacyFingerprint } })
      .where(eq(discoveryArtifacts.id, gap.id));
    const merged = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-legacy",
        requested: "Rotate the webhook secret",
        missing_capability: "tool.rotate_webhook_secret",
      },
      testDb.db,
    );
    expect(merged?.id).toBe(gap.id);
    expect(draftOf(merged).fingerprint).toBe((gap.draft as Record<string, unknown>).fingerprint);
  });

  test("the same need in another tenant stays a separate gap", async () => {
    const other = await seedTenant(testDb.db, { slug: "cap-gaps-2", display_name: "Other" });
    const mine = await recordGapCandidate(
      {
        tenant_id: tenantId,
        conversation_id: "conv-iso",
        requested: "Approve a waiting run",
        missing_capability: "tool.approve_task_run",
      },
      testDb.db,
    );
    const theirs = await recordGapCandidate(
      {
        tenant_id: other.id,
        conversation_id: "conv-iso",
        requested: "Approve a waiting run",
        missing_capability: "tool.approve_task_run",
      },
      testDb.db,
    );
    expect(theirs?.id).not.toBe(mine?.id);
    expect(theirs?.tenant_id).toBe(other.id);
    expect(draftOf(theirs).occurrences).toBe(1);
  });
});
