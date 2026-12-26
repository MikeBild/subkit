import { INVALID_TIMEZONE } from "@shared/error-taxonomy.ts";
import { and, asc, eq, isNull } from "drizzle-orm";
import { auditAwait } from "../audit/audit.ts";
import { resolveActor } from "../audit/recorders/types.ts";
import { AuditAction, type AuditActorType } from "../audit/types.ts";
import type { ResolvedPrincipal } from "../auth/types.ts";
import { lockCatalogVocabulary } from "../db/catalog-vocabulary.ts";
import type { Db, Executor } from "../db/client.ts";
import type { ListResult } from "../db/list-result.ts";
import {
  conversations,
  workflows,
  workflowsSchedules,
  workflowVersions,
} from "../db/schema/index.ts";
import { validateAgainstJsonSchema } from "../execution/engine/envelope.ts";
import { chooseEnvironment } from "../identity/core/default-environment.ts";
import { personalDefaultEnvironment } from "../identity/setup-preferences.ts";
import { emitResourceChange } from "../pubsub/resource-changes.ts";
import { isRecord } from "../utils/index.ts";
import {
  describeUnsetWriteInputs,
  normalizeWorkflowRunInput,
  unsetWriteInputs,
} from "../workflows/run-input.ts";
import type { ScheduleTrigger } from "../workflows/types.ts";
import { isIanaTimeZone, WorkflowDefSchema } from "../workflows/types.ts";
import { stripCalendarGates } from "./calendar-gates.ts";
import { pausesOnly } from "./core/schedule-update.ts";
import { parseCronExpression } from "./cron.ts";
import {
  type ScheduleInputVersions,
  scheduleInputMismatchError,
} from "./schedule-input-mismatch.ts";

function assertTimeZone(timezone: string | undefined): void {
  if (timezone === undefined || isIanaTimeZone(timezone)) return;
  throw Object.assign(
    new Error(
      `timezone "${timezone}" is not a known IANA time zone; use a name such as Europe/Berlin or UTC`,
    ),
    { code: INVALID_TIMEZONE, field: "timezone" },
  );
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

export interface ScheduleRow {
  id: string;
  tenant_id: string;
  workflow_id: string;
  cron: string;
  timezone: string;
  paused: boolean;
  execution_mode: "dev" | "prod";
  admission_hold: typeof workflowsSchedules.$inferSelect.admission_hold;
  input_error: typeof workflowsSchedules.$inferSelect.input_error;
  input: unknown;
  last_enqueued_at: Date | null;
  paused_at: Date | null;
  paused_reason: "repeated_failures" | null;
  paused_failure_class: string | null;
  paused_failure_count: number | null;
  failures_reset_at: Date | null;
  draft_conversation_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export type ScheduleCreator = Pick<ResolvedPrincipal, "kind" | "id" | "tenant_id">;

function creatorUserId(creator: ScheduleCreator): string | null {
  return creator.kind === "user" ? creator.id : null;
}

interface CreateScheduleInput {
  tenant_id: string;
  workflow_id: string;
  cron: string;
  timezone?: string;
  execution_mode?: "dev" | "prod";
  input?: unknown;
  paused?: boolean;
  creator: ScheduleCreator | null;
  draft_conversation_id?: string | null;
}

type CreateScheduleOutcome = {
  status: "created" | "updated";
  row: ScheduleRow;
};

export type ScheduleInputIssue = { path: string; message: string };

export type ScheduleInputError = {
  checked_version_id: string;
  issues: ScheduleInputIssue[];
};

function scheduleInputIssues(errors: string[]): ScheduleInputIssue[] {
  return errors.map((error) => {
    const separator = error.indexOf(": ");
    return separator === -1
      ? { path: "$input", message: error }
      : { path: error.slice(0, separator), message: error.slice(separator + 2) };
  });
}

export async function validateScheduleInput(
  db: Executor,
  tenant_id: string,
  workflow_id: string,
  input: unknown,
): Promise<ScheduleInputError | null> {
  const rows = await db
    .select({ version_id: workflows.current_version_id, dag: workflowVersions.dag })
    .from(workflows)
    .leftJoin(
      workflowVersions,
      and(
        eq(workflowVersions.tenant_id, workflows.tenant_id),
        eq(workflowVersions.workflow_id, workflows.id),
        eq(workflowVersions.id, workflows.current_version_id),
      ),
    )
    .where(
      and(
        eq(workflows.tenant_id, tenant_id),
        eq(workflows.id, workflow_id),
        isNull(workflows.deleted_at),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row?.version_id || !row.dag) return null;
  const definition = WorkflowDefSchema.parse(row.dag);
  const unset = unsetWriteInputs(definition, stripCalendarGates(input));
  if (unset.length > 0)
    return {
      checked_version_id: row.version_id,
      issues: unset.map((entry) => ({
        path: `$input.${entry.input}`,
        message: describeUnsetWriteInputs([entry]),
      })),
    };
  if (!definition.input_schema) return null;
  const check = validateAgainstJsonSchema(
    normalizeWorkflowRunInput(stripCalendarGates(input), definition.input_schema),
    definition.input_schema,
    "$input",
  );
  return check.valid
    ? null
    : { checked_version_id: row.version_id, issues: scheduleInputIssues(check.errors) };
}

function inputFitsVersion(dag: unknown, input: unknown): boolean {
  const parsed = WorkflowDefSchema.safeParse(dag);
  if (!parsed.success) return false;
  const schema = parsed.data.input_schema;
  if (!schema) return true;
  return validateAgainstJsonSchema(
    normalizeWorkflowRunInput(stripCalendarGates(input), schema),
    schema,
    "$input",
  ).valid;
}

async function scheduleInputVersions(
  db: Executor,
  tenant_id: string,
  workflow_id: string,
  input: unknown,
): Promise<ScheduleInputVersions> {
  const [wf] = await db
    .select({ current: workflows.current_version_id, draft: workflows.draft_version_id })
    .from(workflows)
    .where(and(eq(workflows.tenant_id, tenant_id), eq(workflows.id, workflow_id)))
    .limit(1);
  const version = async (id: string | null | undefined) => {
    if (!id) return null;
    const [row] = await db
      .select({
        id: workflowVersions.id,
        version: workflowVersions.version,
        dag: workflowVersions.dag,
      })
      .from(workflowVersions)
      .where(
        and(
          eq(workflowVersions.tenant_id, tenant_id),
          eq(workflowVersions.workflow_id, workflow_id),
          eq(workflowVersions.id, id),
        ),
      )
      .limit(1);
    return row ?? null;
  };
  const active = await version(wf?.current);
  const draft = wf?.draft && wf.draft !== wf.current ? await version(wf.draft) : null;
  return {
    active_version: active?.version ?? null,
    prepared:
      draft && inputFitsVersion(draft.dag, input) ? { id: draft.id, version: draft.version } : null,
  };
}

async function invalidScheduleInput(
  db: Executor,
  tenant_id: string,
  workflow_id: string,
  input: unknown,
  input_error: ScheduleInputError,
  kept_existing_input: boolean,
): Promise<never> {
  throw scheduleInputMismatchError(
    input_error,
    await scheduleInputVersions(db, tenant_id, workflow_id, input),
    kept_existing_input,
  );
}

export async function createSchedule(
  db: Db,
  input: CreateScheduleInput,
): Promise<CreateScheduleOutcome> {
  return db.transaction(async (tx) => {
    const draft_conversation_id = input.draft_conversation_id
      ? await lockOpenDraftConversation(tx, input.tenant_id, input.draft_conversation_id)
      : null;
    await lockCatalogVocabulary(tx, input.tenant_id);
    return createScheduleLocked(tx, { ...input, draft_conversation_id });
  });
}

async function lockOpenDraftConversation(
  tx: Executor,
  tenant_id: string,
  conversation_id: string,
): Promise<string | null> {
  const [conversation] = await tx
    .select({ status: conversations.status })
    .from(conversations)
    .where(and(eq(conversations.tenant_id, tenant_id), eq(conversations.id, conversation_id)))
    .for("update")
    .limit(1);
  if (conversation?.status === "abandoned")
    throw Object.assign(new Error("the conversation that prepares this schedule was abandoned"), {
      code: "conversation_abandoned",
    });
  return conversation ? conversation_id : null;
}

export async function discardDraftSchedules(
  tx: Executor,
  p: {
    tenant_id: string;
    conversation_id: string;
    actor_id: string | null;
    actor_type?: AuditActorType;
  },
): Promise<number> {
  await tx
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.tenant_id, p.tenant_id), eq(conversations.id, p.conversation_id)))
    .for("update");
  const prepared = and(
    eq(workflowsSchedules.draft_conversation_id, p.conversation_id),
    eq(workflowsSchedules.paused, true),
  );
  const candidates = await tx
    .select({ id: workflowsSchedules.id, workflow_id: workflowsSchedules.workflow_id })
    .from(workflowsSchedules)
    .where(and(eq(workflowsSchedules.tenant_id, p.tenant_id), prepared))
    .orderBy(asc(workflowsSchedules.workflow_id));
  let discarded = 0;
  for (const candidate of candidates) {
    const [workflow] = await tx
      .select({ current_version_id: workflows.current_version_id })
      .from(workflows)
      .where(and(eq(workflows.tenant_id, p.tenant_id), eq(workflows.id, candidate.workflow_id)))
      .for("update")
      .limit(1);
    if (workflow?.current_version_id) continue;
    const [removed] = await tx
      .delete(workflowsSchedules)
      .where(
        and(
          eq(workflowsSchedules.tenant_id, p.tenant_id),
          prepared,
          eq(workflowsSchedules.id, candidate.id),
        ),
      )
      .returning({
        id: workflowsSchedules.id,
        tenant_id: workflowsSchedules.tenant_id,
        workflow_id: workflowsSchedules.workflow_id,
      });
    if (!removed) continue;
    discarded += 1;
    await scheduleChanged(tx, removed);
    await auditAwait(
      {
        tenant_id: p.tenant_id,
        ...resolveActor({
          tenant_id: p.tenant_id,
          actor_id: p.actor_id,
          ...(p.actor_type !== undefined ? { actor_type: p.actor_type } : {}),
        }),
        action: AuditAction.SCHEDULE_DELETED,
        resource_type: "schedule",
        resource_id: removed.id,
        result: "success",
        metadata: {
          workflow_id: removed.workflow_id,
          conversation_id: p.conversation_id,
          reason: "draft_abandoned",
        },
      },
      tx,
    );
  }
  return discarded;
}

export async function releaseDraftSchedules(
  tx: Executor,
  tenant_id: string,
  conversation_id: string,
): Promise<void> {
  await tx
    .update(workflowsSchedules)
    .set({ draft_conversation_id: null })
    .where(
      and(
        eq(workflowsSchedules.tenant_id, tenant_id),
        eq(workflowsSchedules.draft_conversation_id, conversation_id),
      ),
    );
}

export async function createScheduleLocked(
  db: Executor,
  input: CreateScheduleInput,
): Promise<CreateScheduleOutcome> {
  const parsed = parseCronExpression(input.cron);
  if (!parsed.ok) {
    throw Object.assign(new Error(`invalid cron: ${parsed.reason}`), {
      code: "invalid_cron",
      reason: parsed.reason,
    });
  }
  assertTimeZone(input.timezone);
  const wf = await db
    .select({ id: workflows.id, lifecycle: workflows.lifecycle })
    .from(workflows)
    .where(
      and(
        eq(workflows.tenant_id, input.tenant_id),
        eq(workflows.id, input.workflow_id),
        isNull(workflows.deleted_at),
      ),
    )
    .limit(1);
  if (wf.length === 0) {
    throw Object.assign(new Error("workflow_not_found"), { code: "workflow_not_found" });
  }
  if (wf[0]?.lifecycle === "archived") {
    throw Object.assign(
      new Error("workflow is archived; restore it to active before scheduling it"),
      { code: "workflow_archived" },
    );
  }
  const existing = await db
    .select({
      id: workflowsSchedules.id,
      input: workflowsSchedules.input,
      execution_mode: workflowsSchedules.execution_mode,
      draft_conversation_id: workflowsSchedules.draft_conversation_id,
    })
    .from(workflowsSchedules)
    .where(
      and(
        eq(workflowsSchedules.tenant_id, input.tenant_id),
        eq(workflowsSchedules.workflow_id, input.workflow_id),
      ),
    )
    .limit(1);
  const prior = existing[0] as
    | {
        id: string;
        input: unknown;
        execution_mode: "dev" | "prod";
        draft_conversation_id: string | null;
      }
    | undefined;
  const scheduleInput = input.input === undefined ? (prior?.input ?? null) : input.input;
  const input_error = await validateScheduleInput(
    db,
    input.tenant_id,
    input.workflow_id,
    scheduleInput,
  );
  if (input_error)
    await invalidScheduleInput(
      db,
      input.tenant_id,
      input.workflow_id,
      scheduleInput,
      input_error,
      input.input === undefined && prior !== undefined,
    );
  if (prior) {
    const updated = await db
      .update(workflowsSchedules)
      .set({
        cron: input.cron,
        timezone: input.timezone ?? "UTC",
        paused: input.paused ?? false,
        paused_at: null,
        paused_reason: null,
        paused_failure_class: null,
        paused_failure_count: null,
        failures_reset_at: new Date(),
        execution_mode: chooseEnvironment({
          requested: input.execution_mode,
          current: prior.execution_mode,
        }),
        input: scheduleInput as never,
        input_error: null,
        created_by: input.creator ? creatorUserId(input.creator) : null,
        draft_conversation_id: keptDraftOwner(
          prior.draft_conversation_id,
          input.draft_conversation_id,
        ),
        updated_at: new Date(),
      })
      .where(
        and(eq(workflowsSchedules.tenant_id, input.tenant_id), eq(workflowsSchedules.id, prior.id)),
      )
      .returning();
    await scheduleChanged(db, updated[0] as ScheduleRow | undefined);
    return { status: "updated", row: updated[0] as ScheduleRow };
  }
  const rows = await db
    .insert(workflowsSchedules)
    .values({
      tenant_id: input.tenant_id,
      workflow_id: input.workflow_id,
      cron: input.cron,
      timezone: input.timezone ?? "UTC",
      paused: input.paused ?? false,
      execution_mode: chooseEnvironment({
        requested: input.execution_mode,
        personal: await personalDefaultEnvironment(db, input.tenant_id, input.creator),
      }),
      input: scheduleInput as never,
      input_error: null,
      created_by: input.creator ? creatorUserId(input.creator) : null,
      draft_conversation_id: input.draft_conversation_id ?? null,
    })
    .returning();
  await scheduleChanged(db, rows[0] as ScheduleRow | undefined);
  return { status: "created", row: rows[0] as ScheduleRow };
}

function keptDraftOwner(owner: string | null, writer: string | null | undefined): string | null {
  return owner !== null && owner === writer ? owner : null;
}

async function scheduleChanged(
  db: Executor,
  row: { id: string; tenant_id: string; workflow_id: string } | undefined,
): Promise<void> {
  if (!row) return;
  await emitResourceChange(db, {
    tenant_id: row.tenant_id,
    type: "workflow.automation_changed",
    ids: { workflow_id: row.workflow_id, schedule_id: row.id },
  });
}

export async function listSchedules(
  db: Db,
  tenant_id: string,
  workflow_id?: string,
): Promise<ListResult<ScheduleRow>> {
  const tenantConds = [eq(workflowsSchedules.tenant_id, tenant_id)];
  if (workflow_id) tenantConds.push(eq(workflowsSchedules.workflow_id, workflow_id));
  const rows = (await db
    .select()
    .from(workflowsSchedules)
    .where(and(...tenantConds))
    .orderBy(asc(workflowsSchedules.created_at), asc(workflowsSchedules.id))) as ScheduleRow[];
  return { rows, total: rows.length };
}

export async function getSchedule(
  db: Executor,
  tenant_id: string,
  id: string,
): Promise<ScheduleRow | null> {
  const rows = await db
    .select()
    .from(workflowsSchedules)
    .where(and(eq(workflowsSchedules.tenant_id, tenant_id), eq(workflowsSchedules.id, id)))
    .limit(1);
  return (rows[0] as ScheduleRow | undefined) ?? null;
}

interface UpdateScheduleInput {
  cron?: string;
  timezone?: string;
  execution_mode?: "dev" | "prod";
  paused?: boolean;
  input?: unknown;
  created_by?: string | null;
  draft_conversation_id?: string | null;
}

export async function updateSchedule(
  db: Db,
  tenant_id: string,
  id: string,
  patch: UpdateScheduleInput,
): Promise<ScheduleRow | null> {
  return db.transaction(async (tx) => {
    await lockCatalogVocabulary(tx, tenant_id);
    return updateScheduleLocked(tx, tenant_id, id, patch);
  });
}

async function updateScheduleLocked(
  db: Executor,
  tenant_id: string,
  id: string,
  patch: UpdateScheduleInput,
): Promise<ScheduleRow | null> {
  if (patch.cron !== undefined) {
    const parsed = parseCronExpression(patch.cron);
    if (!parsed.ok) {
      throw Object.assign(new Error(`invalid cron: ${parsed.reason}`), {
        code: "invalid_cron",
        reason: parsed.reason,
      });
    }
  }
  assertTimeZone(patch.timezone);
  const existing = await getSchedule(db, tenant_id, id);
  if (!existing) return null;
  const pauseOnly = pausesOnly(patch);
  const nextInput = patch.input === undefined ? existing.input : patch.input;
  const input_error = pauseOnly
    ? null
    : await validateScheduleInput(db, tenant_id, existing.workflow_id, nextInput);
  if (input_error)
    await invalidScheduleInput(
      db,
      tenant_id,
      existing.workflow_id,
      nextInput,
      input_error,
      patch.input === undefined,
    );
  const set: Record<string, unknown> = {
    updated_at: new Date(),
    ...(pauseOnly
      ? {}
      : {
          input_error: null,
          ...(existing.admission_hold?.reason_code === "input_required"
            ? { admission_hold: null }
            : {}),
        }),
  };
  if (patch.cron !== undefined) set.cron = patch.cron;
  if (patch.timezone !== undefined) set.timezone = patch.timezone;
  if (patch.execution_mode !== undefined) set.execution_mode = patch.execution_mode;
  if (patch.paused !== undefined) {
    set.paused = patch.paused;
    set.paused_at = null;
    set.paused_reason = null;
    set.paused_failure_class = null;
    set.paused_failure_count = null;
    if (existing.paused && !patch.paused) set.failures_reset_at = new Date();
  }
  if (patch.input !== undefined) set.input = patch.input;
  if (patch.created_by !== undefined) set.created_by = patch.created_by;
  set.draft_conversation_id =
    patch.paused === false
      ? null
      : keptDraftOwner(existing.draft_conversation_id, patch.draft_conversation_id);
  const rows = await db
    .update(workflowsSchedules)
    .set(set)
    .where(and(eq(workflowsSchedules.tenant_id, tenant_id), eq(workflowsSchedules.id, id)))
    .returning();
  await scheduleChanged(db, rows[0] as ScheduleRow | undefined);
  return (rows[0] as ScheduleRow | undefined) ?? null;
}

export async function deleteSchedule(db: Db, tenant_id: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(workflowsSchedules)
    .where(and(eq(workflowsSchedules.tenant_id, tenant_id), eq(workflowsSchedules.id, id)))
    .returning({
      id: workflowsSchedules.id,
      tenant_id: workflowsSchedules.tenant_id,
      workflow_id: workflowsSchedules.workflow_id,
    });
  await scheduleChanged(db, rows[0]);
  return rows.length > 0;
}

interface BindScheduleFromWorkflowInput {
  tenant_id: string;
  workflow_id: string;
  trigger: ScheduleTrigger;
  actor_id: string | null;
  actor_type?: AuditActorType;
}

type BindScheduleOutcome =
  | { status: "created"; row: ScheduleRow }
  | { status: "updated"; row: ScheduleRow }
  | { status: "noop"; row: ScheduleRow };

function personOf(input: { actor_id: string | null; actor_type?: AuditActorType }): string | null {
  return input.actor_type === "user" ? input.actor_id : null;
}

export async function bindFromWorkflow(
  db: Executor,
  input: BindScheduleFromWorkflowInput,
): Promise<BindScheduleOutcome> {
  const parsed = parseCronExpression(input.trigger.cron);
  if (!parsed.ok) {
    throw Object.assign(new Error(`invalid cron: ${parsed.reason}`), {
      code: "invalid_cron",
      reason: parsed.reason,
    });
  }
  const inputPayload = {
    business_days_only: input.trigger.business_days_only ?? false,
    skip_dates: input.trigger.skip_dates ?? [],
  };
  const tz = input.trigger.tz;
  assertTimeZone(tz);

  const existingRows = await db
    .select()
    .from(workflowsSchedules)
    .where(
      and(
        eq(workflowsSchedules.tenant_id, input.tenant_id),
        eq(workflowsSchedules.workflow_id, input.workflow_id),
      ),
    )
    .limit(1);
  const prior = existingRows[0] as ScheduleRow | undefined;
  const executionMode = chooseEnvironment({
    requested: input.trigger.execution_mode,
    current: prior?.execution_mode,
    personal: prior
      ? null
      : await personalDefaultEnvironment(
          db,
          input.tenant_id,
          input.actor_type === "user" && input.actor_id
            ? { kind: "user", id: input.actor_id, tenant_id: input.tenant_id }
            : null,
        ),
  });

  if (prior) {
    const sameCron = prior.cron === input.trigger.cron;
    const sameTz = prior.timezone === tz;
    const sameExecutionMode = prior.execution_mode === executionMode;
    const priorInput = isRecord(prior.input) ? prior.input : {};
    const mergedInput = { ...priorInput, ...inputPayload };
    const preservedInputKeyCount = Object.keys(priorInput).filter(
      (key) => !(key in inputPayload),
    ).length;
    const sameInput = canonicalJson(priorInput) === canonicalJson(mergedInput);
    if (sameCron && sameTz && sameExecutionMode && sameInput) {
      return { status: "noop", row: prior };
    }
    const updated = await db
      .update(workflowsSchedules)
      .set({
        cron: input.trigger.cron,
        timezone: tz,
        execution_mode: executionMode,
        input: mergedInput as never,
        created_by: personOf(input),
        updated_at: new Date(),
      })
      .where(
        and(eq(workflowsSchedules.tenant_id, input.tenant_id), eq(workflowsSchedules.id, prior.id)),
      )
      .returning();
    const row = (updated[0] as ScheduleRow | undefined) ?? prior;
    await auditAwait(
      {
        tenant_id: input.tenant_id,
        ...resolveActor(input),
        action: AuditAction.SCHEDULE_TRIGGER_BOUND,
        resource_type: "workflow_schedule",
        resource_id: row.id,
        result: "success",
        metadata: {
          workflow_id: input.workflow_id,
          cron: input.trigger.cron,
          tz,
          execution_mode: executionMode,
          business_days_only: input.trigger.business_days_only ?? false,
          skip_date_count: (input.trigger.skip_dates ?? []).length,
          preserved_input_key_count: preservedInputKeyCount,
          kind: "update",
        },
      },
      db,
    );
    return { status: "updated", row };
  }

  const inserted = await db
    .insert(workflowsSchedules)
    .values({
      tenant_id: input.tenant_id,
      workflow_id: input.workflow_id,
      cron: input.trigger.cron,
      timezone: tz,
      paused: false,
      execution_mode: executionMode,
      input: inputPayload as never,
      created_by: personOf(input),
    })
    .returning();
  const row = inserted[0] as ScheduleRow;
  await auditAwait(
    {
      tenant_id: input.tenant_id,
      ...resolveActor(input),
      action: AuditAction.SCHEDULE_TRIGGER_BOUND,
      resource_type: "workflow_schedule",
      resource_id: row.id,
      result: "success",
      metadata: {
        workflow_id: input.workflow_id,
        cron: input.trigger.cron,
        tz,
        execution_mode: executionMode,
        business_days_only: input.trigger.business_days_only ?? false,
        skip_date_count: (input.trigger.skip_dates ?? []).length,
        kind: "create",
      },
    },
    db,
  );
  return { status: "created", row };
}

export async function unbindFromWorkflow(
  db: Executor,
  tenant_id: string,
  workflow_id: string,
  actor_id: string | null,
  actor_type?: AuditActorType,
): Promise<number> {
  const rows = await db
    .delete(workflowsSchedules)
    .where(
      and(
        eq(workflowsSchedules.tenant_id, tenant_id),
        eq(workflowsSchedules.workflow_id, workflow_id),
      ),
    )
    .returning({ id: workflowsSchedules.id });
  for (const row of rows) {
    await auditAwait(
      {
        tenant_id,
        ...resolveActor({
          tenant_id,
          actor_id,
          ...(actor_type !== undefined ? { actor_type } : {}),
        }),
        action: AuditAction.SCHEDULE_TRIGGER_UNBOUND,
        resource_type: "workflow_schedule",
        resource_id: row.id,
        result: "success",
        metadata: { workflow_id },
      },
      db,
    );
  }
  return rows.length;
}
