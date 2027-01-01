import { z } from "@hono/zod-openapi";
import { executionStartTraceId } from "../../audit/execution-traces.ts";
import { AuditAction, type AuditActionValue } from "../../audit/types.ts";
import { loadRecordLinks, type RecordLink } from "../../connectors/index.ts";
import { KEYSET_CURSOR_PATTERN } from "../../db/keyset-cursor.ts";
import {
  type CancelExecutionResult,
  cancelExecutionRequest,
  readStopAnswer,
  resolveUncertainWrite,
} from "../../execution/control-service.ts";
import { EXECUTION_STATUSES } from "../../execution/core/status.ts";
import { describeExecutionEvidence } from "../../execution/evidence.ts";
import type { OutputPayload } from "../../execution/index.ts";
import {
  claimExternalMcpInput,
  executionOutputPayload,
  listExternalMcpInputTasks,
  restoreExternalMcpInput,
  updateExternalMcpInputTask,
} from "../../execution/index.ts";
import {
  type ExecutionListResult,
  type ExecutionRow,
  type ListExecutionsOptions,
  listExecutions,
} from "../../execution/list.ts";
import { loadExecutionOutcome } from "../../execution/outcome.ts";
import {
  findOwnedExecution,
  findVisibleExecutionRow,
  listExecutionPage,
  listVisibleExecutionSteps,
  loadExecutionCost,
  loadExecutionDetail,
} from "../../execution/read-service.ts";
import {
  authorizeSensitiveResume,
  isSensitivePayload,
  recoverExecutionPayload,
} from "../../execution/sensitive-payload.ts";
import { findVisibleExecution } from "../../execution/visible-reads.ts";
import { type RunOccurrence, readRunOccurrences } from "../../scheduler/public/missed-runs.ts";
import { IdParam } from "../common-schemas.ts";
import { admissionRejection } from "./execution-admission.ts";
import { ExecutionCost } from "./execution-cost-representation.ts";
import {
  ExecDetailSchema,
  ExecListResponse,
  StepListResponse,
  serializeExec,
  serializeOccurrence,
  serializeResultMarkdown,
  serializeStep,
} from "./execution-representation.ts";
import { HTTP_REFUSAL } from "./http-refusal.ts";
import { defineOperation, isRejection, type Rejection, reject } from "./index.ts";

const ListExecutionsQuery = z
  .object({
    limit: z.coerce.number().int().positive().max(200).optional(),
    cursor: z
      .string()
      .max(128)
      .regex(KEYSET_CURSOR_PATTERN, "must be a cursor returned by next_cursor (<ts>|<uuid>)")
      .optional()
      .describe(
        "Opaque `next_cursor` of the previous page, passed back verbatim. Pages are newest first by (created_at, id) and stay stable while new runs arrive.",
      ),
    workflow_id: z.string().uuid().optional(),
    status: z
      .string()
      .optional()
      .describe(
        "One status, or several separated by commas (`failed,timed_out,aborted`); `total` then counts every run in any of them.",
      ),
    request_source: z.string().optional(),
    q: z.string().trim().min(1).max(200).optional(),
    started_from: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe(
        "Only runs that started at or after this instant (ISO 8601). The same field and bounds `GET /v1/stats/executions` counts on.",
      ),
    started_to: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe("Only runs that started before this instant (ISO 8601, exclusive)."),
    held_effects: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional()
      .describe(
        "Filter by whether one or more steps were held. `true` returns only runs with held effects; `false` returns runs without them.",
      ),
    hold_writes: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional()
      .describe(
        "Filter by trial runs. `true` returns only runs started with writes held (nothing was sent, even when no write step was reached); `false` returns only real runs.",
      ),
    parent_execution_id: z.string().uuid().optional(),
    device_id: z
      .string()
      .uuid()
      .optional()
      .describe("Only runs that wait for this device (status `waiting_for_device`)."),
  })
  .openapi("ListExecutionsQuery");

const ListExecutionsToolInput = z
  .object({
    limit: z.number().int().min(1).max(200).optional(),
    cursor: z
      .string()
      .min(1)
      .max(128)
      .regex(
        KEYSET_CURSOR_PATTERN,
        "Invalid cursor. Omit cursor for the first page; for later pages copy next_cursor from the previous result without changing it. Keep the same filters.",
      )
      .optional()
      .describe(
        "Omit for the first page. For later pages use only the previous result's non-null next_cursor verbatim, with unchanged filters. Never invent a cursor or use a page number.",
      ),
    workflow_id: z.string().uuid().optional(),
    status: z
      .enum(EXECUTION_STATUSES)
      .optional()
      .describe("Filter by outcome only when the task requires it; omit to inspect all outcomes."),
    request_source: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Filter by the run's recorded start channel only when requested, not the current chat channel.",
      ),
    started_from: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe("Only runs that started at or after this instant (ISO 8601)."),
    started_to: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe("Only runs that started before this instant (ISO 8601, exclusive)."),
  })
  .openapi("ListExecutionsToolInput");

const GetExecutionToolInput = z.object({ id: z.string().uuid() }).openapi("GetExecutionToolInput");

type ListQuery = z.infer<typeof ListExecutionsQuery>;
type ListToolArgs = z.infer<typeof ListExecutionsToolInput>;
type ExecutionPage = Awaited<ReturnType<typeof listExecutionPage>>;

interface ExecutionListInput {
  readonly options: Omit<ListExecutionsOptions, "principal">;
  readonly enrich: boolean;
}

type ExecutionListOutcome = ExecutionListResult & {
  readonly occurrences: ReadonlyMap<string, RunOccurrence>;
  readonly enrichment?: Pick<ExecutionPage, "workflow_names" | "failures" | "held_execution_ids">;
};

function listOptionsFromQuery(q: ListQuery): Omit<ListExecutionsOptions, "principal"> {
  return {
    ...(q.limit !== undefined ? { limit: q.limit } : {}),
    ...(q.cursor !== undefined ? { cursor: q.cursor } : {}),
    ...(q.workflow_id !== undefined ? { workflow_id: q.workflow_id } : {}),
    ...(q.status !== undefined ? { status: q.status } : {}),
    ...(q.request_source !== undefined ? { request_source: q.request_source } : {}),
    ...(q.q !== undefined ? { q: q.q } : {}),
    ...(q.started_from !== undefined ? { started_from: new Date(q.started_from) } : {}),
    ...(q.started_to !== undefined ? { started_to: new Date(q.started_to) } : {}),
    ...(q.held_effects !== undefined ? { held_effects: q.held_effects } : {}),
    ...(q.hold_writes !== undefined ? { hold_writes: q.hold_writes } : {}),
    ...(q.parent_execution_id !== undefined ? { parent_execution_id: q.parent_execution_id } : {}),
    ...(q.device_id !== undefined ? { device_id: q.device_id } : {}),
  };
}

function listOptionsFromToolArgs(args: ListToolArgs): Omit<ListExecutionsOptions, "principal"> {
  return {
    ...(args.limit !== undefined ? { limit: args.limit } : {}),
    ...(args.cursor !== undefined ? { cursor: args.cursor } : {}),
    ...(args.workflow_id !== undefined ? { workflow_id: args.workflow_id } : {}),
    ...(args.status !== undefined ? { status: args.status } : {}),
    ...(args.request_source !== undefined ? { request_source: args.request_source } : {}),
    ...(args.started_from !== undefined ? { started_from: new Date(args.started_from) } : {}),
    ...(args.started_to !== undefined ? { started_to: new Date(args.started_to) } : {}),
  };
}

function toolError(outcome: { code: string }) {
  return outcome.code === "unauthorized" ? "principal_required" : "execution_not_found";
}

export const listExecutionsOperation = defineOperation<ExecutionListInput, ExecutionListOutcome>({
  id: "executions.list",
  summary: "List executions",
  permission: "execution:read",
  effect: "read",
  async handler(scope, { options, enrich }) {
    const principal = scope.principal;
    if (!principal) return reject.unauthorized();
    const occurrencesOf = (rows: ExecutionListResult["rows"]) =>
      readRunOccurrences(scope.db, scope.tenant_id, { execution_ids: rows.map((row) => row.id) });
    if (!enrich) {
      const page = await listExecutions(scope.tenant_id, { principal, ...options }, scope.db);
      return { ...page, occurrences: await occurrencesOf(page.rows) };
    }
    const { workflow_names, failures, held_execution_ids, ...page } = await listExecutionPage(
      scope.db,
      principal,
      options,
    );
    const occurrences = await occurrencesOf(page.rows);
    return { ...page, occurrences, enrichment: { workflow_names, failures, held_execution_ids } };
  },
  http: {
    method: "get",
    path: "/v1/executions",
    tags: ["executions"],
    query: ListExecutionsQuery,
    response: ExecListResponse,
    toInput: ({ query }) => ({ options: listOptionsFromQuery(query as ListQuery), enrich: true }),
    toBody: ({ rows, total, next_cursor, enrichment, occurrences }) => ({
      items: rows.map((r) => ({
        ...serializeExec(
          r,
          r.workflow_id ? (enrichment?.workflow_names.get(r.workflow_id) ?? null) : null,
          occurrences.get(r.id) ?? null,
        ),
        held_effects: enrichment?.held_execution_ids.has(r.id) ?? false,
        failure: enrichment?.failures.get(r.id) ?? null,
      })),
      total,
      next_cursor,
    }),
  },
  tool: {
    name: "list_executions",
    description:
      "List recent executions for the tenant (newest first, paged — executions are an unbounded history). Omit cursor on the first page. Use only filters justified by the task; do not invent status, channel or date bounds. When the user names a workflow, first resolve it with get_workflow/find_workflow and pass workflow_id; never treat the tenant-wide latest execution as evidence for a named workflow. started_from/started_to narrow to a window on the start time (the window `get_operating_figures` counts over), status to one outcome. `total` is the exact count under the given filters; while `has_more` is true, pass `next_cursor` back verbatim as `cursor` with unchanged filters for the next page. A failed read is missing evidence, not an empty history.",
    input: ListExecutionsToolInput,
    gate: "deferred",
    strict: false,
    toInput: (raw) => ({ options: listOptionsFromToolArgs(raw as ListToolArgs), enrich: false }),
    toResult: (outcome) => {
      if (isRejection(outcome)) return { ok: false, data: { error: "principal_required" } };
      const { rows, total, next_cursor, occurrences } = outcome;
      return {
        ok: true,
        data: {
          items: rows.map((e) => ({
            id: e.id,
            ...describeExecutionEvidence(e),
            workflow_id: e.workflow_id,
            status: e.status,
            started_at: e.started_at,
            finished_at: e.finished_at,
            schedule_occurrence: serializeOccurrence(occurrences.get(e.id)),
          })),
          total,
          returned: rows.length,
          next_cursor,
          has_more: next_cursor !== null,
        },
      };
    },
  },
});

interface ExecutionGetInput {
  readonly id: string;
  readonly with_workflow_name: boolean;
}

interface ExecutionGetResult {
  readonly row: ExecutionRow;
  readonly workflow_name: string | null;
  readonly outcome: Awaited<ReturnType<typeof loadExecutionOutcome>>;
  readonly trace_id: Awaited<ReturnType<typeof executionStartTraceId>>;
  readonly record_links: RecordLink[];
  readonly occurrence: RunOccurrence | null;
}

export const getExecutionOperation = defineOperation<ExecutionGetInput, ExecutionGetResult>({
  id: "executions.get",
  summary: "Get an execution",
  permission: "execution:read",
  resource: { type: "execution", param: "id" },
  effect: "read",
  async handler(scope, { id, with_workflow_name }) {
    const principal = scope.principal;
    if (!principal) return reject.unauthorized();
    const occurrenceOf = async (execution_id: string) =>
      (await readRunOccurrences(scope.db, scope.tenant_id, { execution_ids: [execution_id] })).get(
        execution_id,
      ) ?? null;
    if (with_workflow_name) {
      const detail = await loadExecutionDetail(scope.db, principal, id);
      if (!detail) return reject.notFound("execution");
      return {
        ...detail,
        record_links: await loadRecordLinks(scope.db, detail.row),
        occurrence: await occurrenceOf(detail.row.id),
      };
    }
    const row = await findVisibleExecution(scope.db, scope.tenant_id, id, principal);
    if (!row) return reject.notFound("execution");
    const trace_id = await executionStartTraceId(scope.db, scope.tenant_id, row.id);
    const outcome = await loadExecutionOutcome(scope.tenant_id, row, scope.db);
    const record_links = await loadRecordLinks(scope.db, row);
    const occurrence = await occurrenceOf(row.id);
    return { row, workflow_name: null, outcome, trace_id, record_links, occurrence };
  },
  http: {
    method: "get",
    path: "/v1/executions/{id}",
    tags: ["executions"],
    params: IdParam,
    response: ExecDetailSchema,
    errors: { 404: "Not found" },
    toInput: ({ param }) => ({ id: (param as { id: string }).id, with_workflow_name: true }),
    toBody: ({ row, workflow_name, outcome, trace_id, record_links, occurrence }) => ({
      ...serializeExec(row, workflow_name, occurrence),
      outcome,
      trace_id,
      ...serializeResultMarkdown(row),
      record_links,
    }),
  },
  tool: {
    name: "get_execution",
    description:
      "Fetch one execution by id (full row including status, timestamps and `caller`: who started it, how SubKit verified them, over which channel, and the originating run for nested runs) plus its structured `outcome`: kind (succeeded / failed / held = writes held in a preview, nothing written / partial = a tolerated step failure / running), the failed step, its cause class and error code, step counts, and the output-contract verdict.",
    input: GetExecutionToolInput,
    gate: "enforced",
    toInput: (raw) => ({ id: (raw as { id: string }).id, with_workflow_name: false }),
    toResult: (outcome) => {
      if (isRejection(outcome)) return { ok: false, data: { error: toolError(outcome) } };
      const { row: e, outcome: executionOutcome, trace_id, record_links, occurrence } = outcome;
      return {
        ok: true,
        data: {
          execution: {
            id: e.id,
            ...describeExecutionEvidence(e),
            workflow_id: e.workflow_id,
            workflow_version_id: e.workflow_version_id,
            status: e.status,
            request_source: e.request_source,
            trace_id,
            parent_execution_id: e.parent_execution_id,
            input: isSensitivePayload(e.input) ? null : e.input,
            started_at: e.started_at,
            finished_at: e.finished_at,
            created_at: e.created_at,
            ...serializeResultMarkdown(e),
            record_links,
            schedule_occurrence: serializeOccurrence(occurrence),
          },
          outcome: executionOutcome,
        },
      };
    },
  },
});

type VisibleStepRow = NonNullable<Awaited<ReturnType<typeof listVisibleExecutionSteps>>>[number];

interface VisibleStep {
  readonly row: VisibleStepRow;
  readonly result: OutputPayload | null;
}

export const listExecutionStepsOperation = defineOperation<{ readonly id: string }, VisibleStep[]>({
  id: "executions.steps",
  summary: "List steps for an execution",
  permission: "execution:read",
  resource: { type: "execution", param: "id" },
  effect: "read",
  async handler(scope, { id }) {
    const principal = scope.principal;
    if (!principal) return reject.unauthorized();
    const rows = await listVisibleExecutionSteps(scope.db, principal, id);
    if (!rows) return reject.notFound("execution");
    return Promise.all(
      rows.map(async (row) => ({
        row,
        result: await executionOutputPayload(
          scope.db,
          scope.tenant_id,
          id,
          row.output_preview ?? null,
        ),
      })),
    );
  },
  http: {
    method: "get",
    path: "/v1/executions/{id}/steps",
    tags: ["executions"],
    params: IdParam,
    response: StepListResponse,
    errors: { 404: "Not found" },
    toInput: ({ param }) => ({ id: (param as { id: string }).id }),
    toBody: (steps) => ({
      items: steps.map(({ row, result }) => ({ ...serializeStep(row), result })),
    }),
  },
});

export const getExecutionCostOperation = defineOperation<
  { readonly id: string },
  NonNullable<Awaited<ReturnType<typeof loadExecutionCost>>>
>({
  id: "executions.cost",
  summary: "Cost + token attribution for an execution",
  permission: "execution:read",
  resource: { type: "execution", param: "id" },
  effect: "read",
  async handler(scope, { id }) {
    const principal = scope.principal;
    if (!principal) return reject.unauthorized();
    return (await loadExecutionCost(scope.db, principal, id)) ?? reject.notFound("execution");
  },
  http: {
    method: "get",
    path: "/v1/executions/{id}/cost",
    tags: ["executions"],
    params: IdParam,
    response: ExecutionCost,
    errors: { 404: "Not found" },
    toInput: ({ param }) => ({ id: (param as { id: string }).id }),
    toBody: (cost) => cost,
  },
});

const SensitiveResultResponse = z.object({ result: z.unknown() });

export const getSensitiveExecutionResultOperation = defineOperation<
  { readonly id: string },
  z.infer<typeof SensitiveResultResponse>
>({
  id: "executions.result",
  summary: "Get the result of a sensitive execution for its original caller",
  permission: "execution:read",
  resource: { type: "execution", param: "id" },
  effect: "read",
  async handler(scope, { id }) {
    const principal = scope.principal;
    if (!principal) return reject.unauthorized();
    const row = await findVisibleExecutionRow(scope.db, principal, id);
    if (
      row?.status !== "succeeded" ||
      !isSensitivePayload(row.input) ||
      !isSensitivePayload(row.sensitive_result)
    )
      return reject.notFound("execution_result");
    try {
      await authorizeSensitiveResume(scope.db, row, principal);
    } catch (error) {
      return admissionRejection(error, {
        db: scope.db,
        principal,
        workflow_id: row.workflow_id,
        request_source: scope.request_source ?? "api",
        execution_id: row.id,
      });
    }
    return {
      result: recoverExecutionPayload(row.sensitive_result, principal.tenant_id, row.id, "result"),
    };
  },
  http: {
    method: "get",
    path: "/v1/executions/{id}/result",
    tags: ["executions"],
    params: IdParam,
    response: SensitiveResultResponse,
    errors: {
      403: "The authenticated caller does not match the original sensitive execution",
      404: "Not found",
    },
    toInput: ({ param }) => ({ id: (param as { id: string }).id }),
    toBody: (body) => body,
  },
});

const AbortExecutionToolInput = z
  .object({
    execution_id: z
      .string()
      .uuid()
      .describe("The run to stop, from run_workflow or list_executions."),
  })
  .openapi("AbortExecutionToolInput");

const executionNotFound = () => reject.notFound("execution");

function refusedExecution({ code, message }: Rejection = executionNotFound()) {
  return { ok: false as const, error_code: code, message };
}

export const cancelExecutionOperation = defineOperation<
  { readonly id: string },
  CancelExecutionResult
>({
  id: "executions.cancel",
  summary: "Cancel an in-flight execution",
  permission: "execution:abort",
  resource: { type: "execution", param: "id" },
  effect: "write",
  audit: AuditAction.EXECUTION_ABORT_REQUESTED,
  async handler(scope, { id }) {
    const principal = scope.principal;
    if (!principal) return reject.unauthorized();
    const stop = await cancelExecutionRequest(scope.db, {
      principal,
      execution_id: id,
      request_source: scope.request_source ?? "api",
      boss: scope.boss,
    });
    return stop ?? executionNotFound();
  },
  http: {
    method: "post",
    path: "/v1/executions/{id}/cancel",
    tags: ["executions"],
    params: IdParam,
    response: z.null(),
    success: { status: 202, description: "Cancellation requested", empty: true },
    errors: { 404: "Not found" },
    toInput: ({ param }) => ({ id: (param as { id: string }).id }),
    toBody: () => null,
  },
  tool: {
    name: "abort_execution",
    description:
      "Stop a workflow run that is queued, waiting or running. Use it only when the person asks to stop that run. Steps that already ran are not undone; never say that a write was reversed. For a run of a task use `abort_task_run`.",
    input: AbortExecutionToolInput,
    gate: "enforced",
    permission: { resourceType: "execution", resourceIdArg: "execution_id", ...HTTP_REFUSAL },
    requestSource: (ctx) => (ctx.surface === "mcp" ? "mcp" : "chat"),
    async precheck(ctx, args) {
      const { execution_id } = args as z.infer<typeof AbortExecutionToolInput>;
      if (!ctx.principal) return { ok: true };
      const row = await findOwnedExecution(ctx.db, ctx.principal, execution_id);
      return row ? { ok: true } : { ok: false, result: refusedExecution() };
    },
    toInput: (raw) => ({ id: (raw as z.infer<typeof AbortExecutionToolInput>).execution_id }),
    async toResult(outcome, { id }, ctx) {
      if (isRejection(outcome)) return refusedExecution(outcome);
      const answer = ctx.principal
        ? await readStopAnswer(ctx.db, ctx.principal, id, outcome)
        : null;
      return answer ? { ok: true, data: answer } : refusedExecution();
    },
  },
});

const ExternalMcpTaskInputBody = z
  .object({
    input_request_id: z.string().min(1).max(500),
    input_request_revision: z.string().regex(/^[a-f0-9]{64}$/),
    input: z.unknown(),
  })
  .openapi("ExternalMcpTaskInputBody");

const ExternalMcpTaskInputResponse = z
  .object({ status: z.literal("accepted") })
  .openapi("ExternalMcpTaskInputResponse");

const ExternalMcpTaskInputsResponse = z
  .object({
    items: z.array(
      z.object({
        id: z.string().uuid(),
        step_key: z.string(),
        input_requests: z.array(
          z.object({ id: z.string(), revision: z.string(), request: z.unknown() }),
        ),
      }),
    ),
  })
  .openapi("ExternalMcpTaskInputsResponse");

export const listExternalMcpTaskInputsOperation = defineOperation<
  { readonly id: string },
  NonNullable<Awaited<ReturnType<typeof listExternalMcpInputTasks>>>
>({
  id: "executions.external_mcp_task_inputs",
  summary: "List pending external MCP task questions",
  permission: "execution:read",
  resource: { type: "execution", param: "id" },
  effect: "read",
  async handler(scope, { id }) {
    if (!scope.principal) return reject.unauthorized();
    return (
      (await listExternalMcpInputTasks(scope.db, scope.tenant_id, id, scope.principal)) ??
      reject.notFound("execution")
    );
  },
  http: {
    method: "get",
    path: "/v1/executions/{id}/mcp-task-inputs",
    tags: ["executions"],
    params: IdParam,
    response: ExternalMcpTaskInputsResponse,
    errors: { 404: "Not found" },
    toInput: ({ param }) => ({ id: (param as { id: string }).id }),
    toBody: (items) => ({ items }),
  },
});

export const submitExternalMcpTaskInputOperation = defineOperation<
  {
    readonly id: string;
    readonly external_task_id: string;
    readonly body: z.infer<typeof ExternalMcpTaskInputBody>;
  },
  { status: "accepted" }
>({
  id: "executions.external_mcp_task_input",
  summary: "Answer a pending external MCP task question",
  permission: "execution:abort",
  resource: { type: "execution", param: "id" },
  effect: "write",
  audit: AuditAction.EXECUTION_EXTERNAL_MCP_INPUT_SUBMITTED as AuditActionValue,
  async handler(scope, { id, external_task_id, body }) {
    if (!scope.principal) return reject.unauthorized();
    const claim = await claimExternalMcpInput(scope.db, {
      tenant_id: scope.tenant_id,
      execution_id: id,
      external_task_id,
      input_request_id: body.input_request_id,
      input_request_revision: body.input_request_revision,
      principal: scope.principal,
    });
    if (claim.kind === "not_found") return reject.notFound("execution");
    if (claim.kind === "not_pending")
      return reject.conflict(
        "This external MCP task is not waiting for input.",
        undefined,
        "mcp_task_not_pending",
      );
    if (claim.kind === "forbidden")
      return reject.forbidden("This task must be answered by its original actor.");
    if (claim.kind === "stale")
      return reject.conflict(
        "This question is no longer pending. Read the current execution state before answering.",
        undefined,
        "mcp_task_input_stale",
      );
    try {
      const { updateRemoteMcpTask } = await import("../../mcp/index.ts");
      const remote = await updateRemoteMcpTask({
        db: scope.db,
        tenant_id: scope.tenant_id,
        connector_id: claim.row.connector_id,
        task_id: claim.row.remote_task_id,
        ...(claim.row.actor_id ? { actor_id: claim.row.actor_id } : {}),
        environment: claim.execution_mode,
        ...(scope.request_source ? { requestSource: scope.request_source } : {}),
        input: { [body.input_request_id]: body.input },
      });
      const status = typeof remote.status === "string" ? remote.status : "working";
      await updateExternalMcpInputTask(scope.db, claim.row.id, scope.tenant_id, claim.lease_token, {
        status,
        input_requests: remote.inputRequests ?? null,
        ...(typeof remote.pollIntervalMs === "number"
          ? { poll_interval_ms: remote.pollIntervalMs }
          : {}),
      });
      const { enqueueExternalMcpTaskPoll } = await import("../../queue/index.ts");
      await enqueueExternalMcpTaskPoll(
        { tenant_id: scope.tenant_id, external_task_id: claim.row.id },
        scope.boss,
      );
      return { status: "accepted" };
    } catch (error) {
      await restoreExternalMcpInput(scope.db, claim.row, claim.lease_token);
      throw error;
    }
  },
  http: {
    method: "post",
    path: "/v1/executions/{id}/mcp-task-inputs/{external_task_id}",
    tags: ["executions"],
    params: z.object({ id: z.string().uuid(), external_task_id: z.string().uuid() }),
    body: ExternalMcpTaskInputBody,
    response: ExternalMcpTaskInputResponse,
    errors: { 404: "Not found", 409: "The question is no longer pending" },
    toInput: ({ param, json }) => ({
      id: (param as { id: string }).id,
      external_task_id: (param as { external_task_id: string }).external_task_id,
      body: json as z.infer<typeof ExternalMcpTaskInputBody>,
    }),
    toBody: (body) => body,
  },
});

const ResolveWriteBody = z
  .object({
    step_key: z
      .string()
      .min(1)
      .max(300)
      .describe(
        "The step whose change may or may not have reached the target, exactly as the run reports it. A for_each iteration is named with its index, for example `send[3]`.",
      ),
    outcome: z
      .enum(["arrived", "not_arrived"])
      .describe(
        "`arrived`: the change is in the target system; the step counts as done and is not sent again. `not_arrived`: the change is missing; the step is sent again.",
      ),
  })
  .openapi("ExecutionResolveWriteBody");

const ResolveWriteResponse = z
  .object({
    execution_id: z.string().uuid(),
    status: z.enum(["queued", "uncertain"]),
    remaining_step_keys: z.array(z.string()),
  })
  .openapi("ExecutionResolveWriteResponse");

interface ResolveWriteInput {
  readonly id: string;
  readonly body: z.infer<typeof ResolveWriteBody>;
}

type ResolveWriteOutput = z.infer<typeof ResolveWriteResponse>;

export const resolveExecutionWriteOperation = defineOperation<
  ResolveWriteInput,
  ResolveWriteOutput
>({
  id: "executions.resolve_write",
  summary: "Say whether an interrupted change reached its target",
  permission: "execution:abort",
  resource: { type: "execution", param: "id" },
  effect: "write",
  audit: AuditAction.EXECUTION_WRITE_RESOLVED,
  async handler(scope, { id, body }) {
    const principal = scope.principal;
    if (!principal) return reject.unauthorized();
    const result = await resolveUncertainWrite(scope.db, {
      principal,
      execution_id: id,
      step_key: body.step_key,
      outcome: body.outcome,
      request_source: scope.request_source ?? "api",
      boss: scope.boss,
    });
    if (result.kind === "not_found") return reject.notFound("execution");
    if (result.kind === "not_uncertain")
      return reject.conflict(
        "The run is not waiting for an answer about an interrupted change.",
        undefined,
        "execution_not_uncertain",
      );
    if (result.kind === "unknown_step")
      return reject.conflict(
        "This step is not waiting for an answer about an interrupted change.",
        { step_key: body.step_key },
        "step_not_uncertain",
      );
    return { execution_id: id, status: result.status, remaining_step_keys: result.remaining };
  },
  http: {
    method: "post",
    path: "/v1/executions/{id}/resolve-write",
    tags: ["executions"],
    description:
      "A run turns `uncertain` when the engine stopped while a step was sending a change: the change may or may not have reached the target, and the engine never sends it again by itself. Check the target system, then answer per step. The run continues from the queue once every uncertain step is answered. To give up instead, cancel the run.",
    params: IdParam,
    body: ResolveWriteBody,
    response: ResolveWriteResponse,
    success: { status: 200, description: "Answer recorded" },
    errors: { 404: "Not found", 409: "The run or the step is not uncertain" },
    toInput: ({ param, json }) => ({
      id: (param as { id: string }).id,
      body: json as z.infer<typeof ResolveWriteBody>,
    }),
    toBody: (body) => body,
  },
});
