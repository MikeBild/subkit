import { and, eq } from "drizzle-orm";
import { AuditAction, auditAwait } from "../../audit/index.ts";
import { browserSessionDenyReason, sessionSlidingMs } from "../../auth/index.ts";
import { DriverEnum } from "../../connectors/index.ts";
import type { Executor } from "../../db/index.ts";
import {
  connectors,
  roles,
  sessions,
  toolApprovals,
  users,
  withTenantScope,
} from "../../db/index.ts";
import {
  describeExternalCall,
  lockApprovalWorkspace,
  readExternalPolicy,
  sameAction,
  saveExternalPolicy,
} from "../../identity/index.ts";
import type { ApprovalGrantVia } from "../approval.ts";
import { decryptPreview } from "../approval-portal.ts";

export interface ApprovalDecisionInput {
  readonly db: Executor;
  readonly approval_id: string;
  readonly tenant_id: string;
  readonly granted_by_user_id: string | null;
  readonly via: ApprovalGrantVia;
  readonly origin?: Readonly<Record<string, string>>;
  readonly egress_session_id?: string;
}

const refused = {
  ok: false as const,
  code: "approval_rule_refused" as const,
  message:
    "This durable approval is no longer available. Reload the rules and request a fresh approval from an administrator.",
};

export async function grantDurableEgress<T extends { readonly ok: boolean }>(
  input: ApprovalDecisionInput,
  grant: (input: ApprovalDecisionInput) => Promise<T>,
): Promise<T | typeof refused> {
  if (input.via !== "portal" || !input.granted_by_user_id) return refused;
  return withTenantScope(input.db, input.tenant_id, async (tx) => {
    await lockApprovalWorkspace(tx, input.tenant_id);
    const [row] = await tx
      .select()
      .from(toolApprovals)
      .where(
        and(eq(toolApprovals.id, input.approval_id), eq(toolApprovals.tenant_id, input.tenant_id)),
      )
      .for("update");
    const [person] = await tx
      .select({ session: sessions, user: users, role: roles.name })
      .from(sessions)
      .innerJoin(
        users,
        and(eq(users.id, sessions.user_id), eq(users.tenant_id, sessions.tenant_id)),
      )
      .innerJoin(roles, eq(roles.id, users.role_id))
      .where(
        and(
          eq(sessions.id, input.egress_session_id!),
          eq(sessions.tenant_id, input.tenant_id),
          eq(users.id, input.granted_by_user_id!),
        ),
      )
      .for("share");
    const now = new Date();
    if (
      person?.role !== "admin" ||
      person.user.status !== "active" ||
      person.user.deleted_at ||
      browserSessionDenyReason(
        person.session,
        now,
        await sessionSlidingMs(tx, input.tenant_id, person.session.installation_id),
      )
    )
      return refused;
    if (
      row?.tool !== "call_connector" ||
      row.granted_at ||
      row.declined_at ||
      row.consumed_at ||
      row.expires_at <= now
    )
      return refused;
    const action = decryptPreview(row)?.action;
    const target = action?.egress_target;
    if (!target || action?.confirmation_reason?.class !== "egress") return refused;
    const policy = await readExternalPolicy(tx, input.tenant_id);
    if (policy.revision !== target.revision) return refused;
    const [connector] = await tx
      .select()
      .from(connectors)
      .where(and(eq(connectors.id, target.connector_id), eq(connectors.tenant_id, input.tenant_id)))
      .for("share");
    if (!connector || connector.deleted_at || connector.driver !== target.area) return refused;
    const operation =
      target.area === "http"
        ? /^(GET|HEAD|POST|PUT|PATCH|DELETE) (https?:\/\/\S+)$/.exec(target.operation)
        : null;
    const described = await describeExternalCall(
      tx,
      input.tenant_id,
      {
        class: "egress",
        connector_id: connector.id,
        ...(operation
          ? { method: operation[1]!, path: operation[2]! }
          : {
              driver_operation: target.operation,
              method: target.operation,
              mcp_tool: target.operation,
            }),
      },
      policy,
    );
    if (
      !described ||
      described.operation !== target.operation ||
      described.effect.area !== target.area
    )
      return refused;
    const area = DriverEnum.safeParse(described.effect.area);
    if (!area.success) return refused;
    const rule = {
      class: "egress" as const,
      area: area.data,
      connector_id: connector.id,
      operation: target.operation,
      mode: "allow" as const,
    };
    const rules = [...policy.rules.filter((other) => !sameAction(other, rule)), rule];
    if (rules.length > 4096) return refused;
    const result = await grant({ ...input, db: tx });
    if (!result.ok) return result;
    const values = { ...policy, rules, revision: policy.revision + 1 };
    await saveExternalPolicy(tx, input.tenant_id, values);
    await auditAwait(
      {
        tenant_id: input.tenant_id,
        actor_id: input.granted_by_user_id,
        actor_type: "user",
        action: AuditAction.WORKSPACE_EXTERNAL_APPROVALS_CHANGED,
        resource_type: "tenant",
        resource_id: input.tenant_id,
        result: "success",
        before: { revision: policy.revision, rules: policy.rules },
        after: { revision: values.revision, rules },
        metadata: { approval_id: row.id, class: "egress" },
      },
      tx,
    );
    return result;
  });
}

export async function isEgressAdministrator(db: Executor, tenant: string, user: string) {
  const [person] = await db
    .select({ role: roles.name })
    .from(users)
    .innerJoin(roles, eq(users.role_id, roles.id))
    .where(and(eq(users.id, user), eq(users.tenant_id, tenant), eq(users.status, "active")));
  return person?.role === "admin";
}
