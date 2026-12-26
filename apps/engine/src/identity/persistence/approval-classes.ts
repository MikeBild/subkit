import {
  type ApprovalClassModes,
  type ApprovalProfile,
  approvalModes,
  profileModes,
  type SwitchableApprovalClass,
} from "@shared/approval-classes.ts";
import { eq } from "drizzle-orm";
import { AuditAction, auditAwait } from "../../audit/index.ts";
import { type Executor, tenants } from "../../db/index.ts";

export const APPROVAL_CLASSES_POLICY = "approvals.classes";

export class ApprovalClassesError extends Error {
  constructor(readonly code: "tenant_not_found") {
    super(code);
    this.name = "ApprovalClassesError";
  }
}

export async function readApprovalClasses(
  db: Executor,
  tenant_id: string,
): Promise<ApprovalClassModes> {
  const [row] = await db
    .select({ modes: tenants.approval_classes })
    .from(tenants)
    .where(eq(tenants.id, tenant_id))
    .limit(1);
  return approvalModes(row?.modes);
}

export async function approvalClassAllows(
  db: Executor,
  tenant_id: string,
  id: SwitchableApprovalClass,
): Promise<boolean> {
  return (await readApprovalClasses(db, tenant_id))[id] === "allow";
}

export async function changeApprovalClasses(
  db: Executor,
  change: {
    readonly tenant_id: string;
    readonly next: ApprovalClassModes | ApprovalProfile;
    readonly actor_id: string;
    readonly expected?: Readonly<Record<string, "ask" | "allow">>;
    readonly provenance?: Readonly<Record<string, string>>;
  },
): Promise<{
  readonly modes: ApprovalClassModes;
  readonly changed: boolean;
  readonly stale?: true;
}> {
  return db.transaction(async (tx) => {
    const [tenant] = await tx
      .select({ modes: tenants.approval_classes })
      .from(tenants)
      .where(eq(tenants.id, change.tenant_id))
      .for("update")
      .limit(1);
    if (!tenant) throw new ApprovalClassesError("tenant_not_found");
    const before = approvalModes(tenant.modes);
    const expected = change.expected;
    if (
      expected &&
      Object.entries(before).some(
        ([id, mode]) => expected[id] !== undefined && expected[id] !== mode,
      )
    )
      return { modes: before, changed: false, stale: true };
    const next =
      typeof change.next === "string"
        ? profileModes(change.next, before)
        : approvalModes(change.next);
    if (Object.entries(next).every(([id, mode]) => before[id as SwitchableApprovalClass] === mode))
      return { modes: before, changed: false };
    await tx
      .update(tenants)
      .set({ approval_classes: { ...next } })
      .where(eq(tenants.id, change.tenant_id));
    await auditAwait(
      {
        tenant_id: change.tenant_id,
        actor_type: "user",
        actor_id: change.actor_id,
        action: AuditAction.WORKSPACE_APPROVAL_CLASSES_CHANGED,
        resource_type: "tenant",
        resource_id: change.tenant_id,
        result: "success",
        before: { approval_classes: before },
        after: { approval_classes: next },
        metadata: { policy: APPROVAL_CLASSES_POLICY, ...(change.provenance ?? {}) },
      },
      tx,
    );
    return { modes: next, changed: true };
  });
}
