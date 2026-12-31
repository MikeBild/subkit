import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import {
  conversationElicitations,
  type Executor,
  events,
  taskGrants,
  taskRuns,
  tasks,
  tenants,
  toolApprovals,
  users,
  withTenantScope,
  workflowExecutionAuthorities,
  workflows,
} from "../../../db/index.ts";
import { isUuid } from "../../../utils/index.ts";

export interface HeldTaskRun {
  task_id: string;
  task_name: string;
  approval: { id: string; tool: string } | null;
}

export async function heldTaskRun(
  db: Executor,
  tenant_id: string,
  task_run_id: string,
): Promise<HeldTaskRun | null> {
  const [run] = await db
    .select({
      task_id: taskRuns.task_id,
      task_name: tasks.name,
      conversation_id: taskRuns.conversation_id,
    })
    .from(taskRuns)
    .innerJoin(tasks, and(eq(tasks.id, taskRuns.task_id), eq(tasks.tenant_id, taskRuns.tenant_id)))
    .where(and(eq(taskRuns.tenant_id, tenant_id), eq(taskRuns.id, task_run_id)))
    .limit(1);
  if (!run) return null;
  const base = { task_id: run.task_id, task_name: run.task_name };
  if (!run.conversation_id) return { ...base, approval: null };
  const [pending] = await db
    .select({
      approval_id: sql<
        string | null
      >`${conversationElicitations.input}->'commit_intent'->'payload'->>'approval_id'`,
    })
    .from(conversationElicitations)
    .where(
      and(
        eq(conversationElicitations.tenant_id, tenant_id),
        eq(conversationElicitations.conversation_id, run.conversation_id),
        eq(conversationElicitations.status, "pending"),
      ),
    )
    .orderBy(desc(conversationElicitations.created_at))
    .limit(1);
  const approvalId = pending?.approval_id;
  if (!approvalId || !/^[0-9a-f-]{36}$/.test(approvalId)) return { ...base, approval: null };
  const [approval] = await withTenantScope(db, tenant_id, (tx) =>
    tx
      .select({ id: toolApprovals.id, tool: toolApprovals.tool })
      .from(toolApprovals)
      .where(
        and(
          eq(toolApprovals.tenant_id, tenant_id),
          eq(toolApprovals.id, approvalId),
          isNull(toolApprovals.granted_at),
          isNull(toolApprovals.declined_at),
          isNull(toolApprovals.consumed_at),
          gt(toolApprovals.expires_at, sql`now()`),
        ),
      )
      .limit(1),
  );
  return { ...base, approval: approval ?? null };
}

export async function grantedByName(
  db: Executor,
  tenant_id: string,
  approval_id: string,
): Promise<string | null> {
  const [row] = await withTenantScope(db, tenant_id, (tx) =>
    tx
      .select({ email: users.email, display_name: users.display_name })
      .from(toolApprovals)
      .innerJoin(
        users,
        and(eq(users.id, toolApprovals.granted_by_user_id), eq(users.tenant_id, tenant_id)),
      )
      .where(and(eq(toolApprovals.tenant_id, tenant_id), eq(toolApprovals.id, approval_id)))
      .limit(1),
  );
  return row ? (row.display_name ?? row.email) : null;
}

export async function personName(
  db: Executor,
  tenant_id: string,
  user_id: string,
): Promise<string | null> {
  const [row] = await db
    .select({ email: users.email, display_name: users.display_name })
    .from(users)
    .where(and(eq(users.tenant_id, tenant_id), eq(users.id, user_id)))
    .limit(1);
  return row ? (row.display_name ?? row.email) : null;
}

export async function tenantLanguage(db: Executor, tenant_id: string): Promise<"de" | "en"> {
  const [row] = await db
    .select({ language: tenants.language })
    .from(tenants)
    .where(eq(tenants.id, tenant_id))
    .limit(1);
  return row?.language === "de" ? "de" : "en";
}

interface SubjectEvent {
  readonly tenant_id: string;
  readonly type: string;
  readonly workflow_id?: string | null;
  readonly workflow_slug?: string | null;
  readonly payload?: Record<string, unknown> | null;
}

const CONNECTOR_STATES: readonly string[] = [
  "connector.auth_failed",
  "connector.health_changed",
  "connector.oauth.callback_succeeded",
];

const TASK_RUN_STATES: Readonly<Record<string, string>> = {
  "task_run.waiting": "waiting",
  "task_run.result_ready": "result_ready",
};

function stated(event: SubjectEvent, key: string): string | null {
  const value = event.payload?.[key];
  return typeof value === "string" && value ? value : null;
}

export async function subjectName(db: Executor, event: SubjectEvent): Promise<string | null> {
  const { tenant_id } = event;
  const named = stated(event, "workflow_name") ?? stated(event, "task_name");
  if (named) return named;
  const task_id = stated(event, "task_id");
  if (event.type.startsWith("task_run.") && task_id && isUuid(task_id)) {
    const [task] = await db
      .select({ name: tasks.name })
      .from(tasks)
      .where(and(eq(tasks.tenant_id, tenant_id), eq(tasks.id, task_id)))
      .limit(1);
    return task?.name ?? null;
  }
  if (event.type.startsWith("connector.")) return stated(event, "connector_slug");
  const workflow_id = event.workflow_id ?? stated(event, "workflow_id");
  if (!workflow_id || !isUuid(workflow_id)) return event.workflow_slug ?? null;
  const [workflow] = await db
    .select({ name: workflows.name })
    .from(workflows)
    .where(and(eq(workflows.tenant_id, tenant_id), eq(workflows.id, workflow_id)))
    .limit(1);
  return workflow?.name ?? null;
}

async function happenedAgain(
  db: Executor,
  event: SubjectEvent,
  event_id: number,
  key: string,
  types: readonly string[],
): Promise<boolean> {
  const subject = stated(event, key);
  if (!subject) return false;
  const [newer] = await db
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.tenant_id, event.tenant_id),
        gt(events.id, event_id),
        inArray(events.type, [...types]),
        sql`${events.payload}->>${key} = ${subject}`,
      ),
    )
    .limit(1);
  return newer !== undefined;
}

async function permissionStands(
  db: Executor,
  event: SubjectEvent,
  table: typeof workflowExecutionAuthorities | typeof taskGrants,
  id: string | null,
): Promise<boolean> {
  if (!id || !isUuid(id)) return true;
  const [row] = await db
    .select({ revoked_at: table.revoked_at })
    .from(table)
    .where(and(eq(table.tenant_id, event.tenant_id), eq(table.id, id)))
    .limit(1);
  return row !== undefined && row.revoked_at === null;
}

export async function stillConcerns(
  db: Executor,
  event: SubjectEvent,
  event_id: number,
): Promise<boolean> {
  if (event.type === "workflow.approval_expiring")
    return await permissionStands(
      db,
      event,
      workflowExecutionAuthorities,
      stated(event, "authority_id"),
    );
  if (event.type === "task.grant_expiring")
    return await permissionStands(db, event, taskGrants, stated(event, "grant_id"));
  if (CONNECTOR_STATES.includes(event.type))
    return !(await happenedAgain(db, event, event_id, "connector_id", CONNECTOR_STATES));
  const state = TASK_RUN_STATES[event.type];
  const task_run_id = stated(event, "task_run_id");
  if (!state || !task_run_id) return true;
  const [run] = await db
    .select({ state: taskRuns.state, waiting_reason: taskRuns.waiting_reason })
    .from(taskRuns)
    .where(and(eq(taskRuns.tenant_id, event.tenant_id), eq(taskRuns.id, task_run_id)))
    .limit(1);
  if (run?.state !== state) return false;
  if (state === "waiting" && run.waiting_reason !== event.payload?.waiting_reason) return false;
  return !(await happenedAgain(db, event, event_id, "task_run_id", [event.type]));
}
