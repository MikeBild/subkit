import { z } from "@hono/zod-openapi";
import { LOCAL_CONFIRMATION_KIND } from "@shared/device/confirmation.ts";
import type { HandoverCard } from "@shared/device/handover-card.ts";
import type { DeviceCommandKind } from "@shared/device/protocol.ts";
import { findConnectorRowBySlug } from "../../../connectors/index.ts";
import type { Db } from "../../../db/client.ts";
import { dispatchedOutcome, parseCommandArgs } from "../../../devices/core/command-args.ts";
import { conversationCommandId } from "../../../devices/core/command-id.ts";
import { localAgenticRefusal } from "../../../devices/core/run-source.ts";
import { deviceCommandResult, deviceConnectorSlug } from "../../../devices/index.ts";
import { activeAllowances } from "../../../devices/registry.ts";
import {
  askBeforeWritingFor,
  languageFor,
  resolveExternalPolicy,
} from "../../../identity/index.ts";
import {
  browserPartition,
  commandArgsOf,
  type DeviceToolSpec,
  isHandoverTool,
  isVaultTool,
} from "../../core/device-tools/catalog.ts";
import {
  bindingHash,
  confirmationQuestion,
  confirmationTarget,
} from "../../core/device-tools/confirm.ts";
import {
  attemptKey,
  filledBy,
  filledValues,
  handoverDeclined,
  isStuck,
  latestPageStep,
  pageWasOpened,
  resolveRef,
  sameElement,
  stepRecord,
  uncertainSignatures,
} from "../../core/device-tools/history.ts";
import {
  eligibleDevices,
  personalBoundary,
  pickDevice,
  type TurnFacts,
  turnPerson,
  turnRunSource,
} from "../../core/device-tools/palette.ts";
import {
  changedUnknown,
  type DeviceToolOutput,
  deviceToolOutput,
  stoppedOutput,
  successData,
} from "../../core/device-tools/result.ts";
import {
  carriesPage,
  parseBrowserSnapshot,
  windowAfter,
} from "../../core/device-tools/snapshot.ts";
import { assembleDeviceStep, type FilledValue } from "../../core/device-tools/step.ts";
import {
  loadDeviceSteps,
  loadPersonDevices,
  type PendingDeviceCommand,
  recordDeviceStep,
  recordPendingCommand,
} from "../../device-tool-store.ts";
import { elicitationRefusalResult } from "../../elicitation-refusal.ts";
import { decideDeviceTool } from "../../instruction-cover/device-decision.ts";
import { loadTaskRunFacts } from "../../instruction-cover/evidence.ts";
import {
  type BoundActionView,
  type CoverJob,
  chatCoverJob,
  type PersonCoverInput,
  recordPersonCover,
  taskCoverJob,
} from "../../instruction-cover/gate.ts";
import { deviceSignature } from "../../instruction-cover/job.ts";
import { interactivePersonRefusal } from "../../instruction-cover/session.ts";
import { askReasonFields, requestLocalConfirmation } from "../../local-confirmation.ts";
import { requestHandover } from "../../persistence/handover.ts";
import type { ToolContext, ToolResult } from "../index.ts";
import { taskRunMarkerOf } from "../sdk-wrap/task-run-guard.ts";
import { send, toolResult } from "./send.ts";
import { dispatchVaultPending, executeVaultTool } from "./vault.ts";

const DEVICE_ID = z.string().uuid().optional().describe("Only when several devices can do this.");

export function deviceToolInput(spec: DeviceToolSpec) {
  return spec.input.extend({ device_id: DEVICE_ID });
}

interface Turn {
  readonly facts: TurnFacts;
  readonly task_run_id: string | null;
  readonly task_id: string | null;
}

async function turnOf(db: Db, ctx: ToolContext): Promise<Turn> {
  const marker = taskRunMarkerOf(ctx);
  const principal = ctx.principal ?? null;
  if (marker) {
    const task = await loadTaskRunFacts(db, ctx.tenant_id, marker.task_run_id);
    return {
      facts: {
        person_id: principal?.id ?? null,
        interactive: false,
        task: task
          ? { owner_id: task.owner_id, started_by: task.started_by, sealed: marker.sealed === true }
          : { owner_id: "", started_by: null, sealed: true },
      },
      task_run_id: marker.task_run_id,
      task_id: marker.task_id,
    };
  }
  const interactive =
    ctx.surface === "web" &&
    interactivePersonRefusal({ principal, surface: ctx.surface, task_run: false }) === null;
  return {
    facts: { person_id: principal?.id ?? null, interactive, task: null },
    task_run_id: null,
    task_id: null,
  };
}

async function coverJob(db: Db, ctx: ToolContext, turn: Turn, now: Date): Promise<CoverJob | null> {
  const principal = ctx.principal ?? null;
  if (!principal) return null;
  const input: PersonCoverInput = {
    db,
    tenant_id: ctx.tenant_id,
    conversation_id: ctx.conversation_id,
    principal,
    surface: ctx.surface,
    ask_before_writing: ctx.ask_before_writing === true,
    task_run: turn.task_run_id !== null,
    task_run_id: turn.task_run_id,
    tool: "device",
    args: {},
    because: null,
    now,
  };
  return turn.task_run_id !== null
    ? await taskCoverJob(input, principal)
    : await chatCoverJob(input);
}

function text(input: Record<string, unknown>, key: string): string | null {
  const value = input[key];
  return typeof value === "string" ? value : null;
}

export async function dispatchPending(
  db: Db,
  p: {
    readonly tenant_id: string;
    readonly tool_call_id: string;
    readonly pending: PendingDeviceCommand;
    readonly signal: AbortSignal;
    readonly recheck: boolean;
  },
): Promise<DeviceToolOutput> {
  const { pending } = p;
  if (localAgenticRefusal(pending.source) !== null)
    return stoppedOutput("not_started_by_person", localAgenticRefusal(pending.source));
  if (pending.vault) return await dispatchVaultPending(db, p);
  if (p.recheck && pending.ref !== null && pending.tool.startsWith("browser_")) {
    const checked = await send(db, {
      ...p,
      command_id: conversationCommandId({
        owner_kind: pending.owner.kind,
        owner_id: pending.owner.id,
        tool_call_id: `${p.tool_call_id}:recheck`,
      }),
      kind: "browser.snapshot",
      args: pending.partition ? { partition: pending.partition } : {},
    });
    const page =
      checked.kind === "result" && checked.result.status === "done"
        ? parseBrowserSnapshot(checked.result.output)
        : null;
    if (!page || !sameElement(pending.element, page.refs[pending.ref]))
      return stoppedOutput("stale");
  }
  const outcome = await send(db, {
    ...p,
    command_id: pending.command_id,
    kind: pending.kind as DeviceCommandKind,
    args: pending.args,
  });
  const before = pending.page_before
    ? await deviceCommandResult(
        db,
        { tenant_id: p.tenant_id, device_id: pending.device_id },
        pending.page_before,
      )
    : null;
  const output = deviceToolOutput(
    pending.tool,
    dispatchedOutcome(outcome),
    p.tool_call_id,
    before ? { before: before.output } : {},
  );
  const stalled = output.ok && (output.data.unchanged === true || "blocked" in output.data);
  if (outcome.kind !== "refused") {
    const done =
      outcome.kind === "result" && outcome.result.status === "done" ? outcome.result.output : null;
    await recordDeviceStep(
      db,
      p.tenant_id,
      p.tool_call_id,
      stepRecord(
        { ...pending, stalled, completed: output.ok && !stalled },
        done,
        p.tool_call_id,
        changedUnknown(output),
      ),
    );
  }
  return output;
}

async function readOn(
  db: Db,
  p: {
    readonly spec: DeviceToolSpec;
    readonly device: { readonly tenant_id: string; readonly device_id: string };
    readonly owner: PendingDeviceCommand["owner"];
    readonly call_id: string;
    readonly offset: number;
  },
): Promise<DeviceToolOutput> {
  const stored = await deviceCommandResult(
    db,
    p.device,
    conversationCommandId({
      owner_kind: p.owner.kind,
      owner_id: p.owner.id,
      tool_call_id: p.call_id,
    }),
  );
  const readsPage = p.spec.name === "browser_snapshot" || p.spec.name === "browser_extract";
  const fromPage =
    stored !== null && stored.kind !== p.spec.kind && readsPage && carriesPage(stored.output);
  const fits =
    stored !== null &&
    (stored.kind === p.spec.kind ||
      fromPage ||
      (p.spec.name === "computer_snapshot" && windowAfter(stored.output) !== null));
  if (!fits) return stoppedOutput("nothing_to_continue");
  return {
    ok: true,
    data: successData(fromPage ? "browser_snapshot" : p.spec.name, stored.output, p.call_id, {
      offset: p.offset,
    }),
  };
}

function boundView(
  tool: string,
  step: ReturnType<typeof assembleDeviceStep>["step"],
): BoundActionView {
  return {
    verb: tool,
    effect_class: step.phase,
    target: step.target,
    account: null,
    recipients: step.always_ask === null && step.phase === "commit" ? [...step.values] : [],
    content_summary: step.name,
    content: null,
  };
}

async function waitForPerson(
  db: Db,
  ctx: ToolContext,
  p: {
    readonly tool_call_id: string;
    readonly pending: PendingDeviceCommand;
    readonly card: HandoverCard;
    readonly now: Date;
  },
): Promise<ToolResult> {
  const requested = await requestHandover(db, {
    tenant_id: ctx.tenant_id,
    conversation_id: ctx.conversation_id,
    tool_call_id: p.tool_call_id,
    parent_message_id: ctx.assistant_message_id ?? null,
    actor_id: ctx.actor_id,
    card: p.card,
    pending: p.pending,
    locale: await languageFor(ctx.tenant_id, db, ctx.locale),
    requested_at: p.now,
  });
  if (!requested.ok) return elicitationRefusalResult(requested.reason);
  const { elicitation_id, input } = requested;
  return {
    ok: true,
    data: { pending: true, status: "awaiting_person", elicitation_id },
    pause: {
      tool_name: "ask_user_choice",
      summary: p.card.reason,
      elicitation_id,
      input,
    },
  };
}

export async function executeDeviceTool(
  db: Db,
  spec: DeviceToolSpec,
  ctx: ToolContext,
  rawArgs: unknown,
  now: Date = new Date(),
): Promise<ToolResult> {
  const parsed = deviceToolInput(spec).safeParse(rawArgs);
  if (!parsed.success)
    return {
      ok: false,
      error_code: "invalid_arguments",
      message: parsed.error.issues[0]?.message ?? "",
    };
  const input = parsed.data as Record<string, unknown>;
  const tool_call_id = ctx.tool_call_id;
  if (!tool_call_id) return toolResult(stoppedOutput("not_started_by_person"));
  const turn = await turnOf(db, ctx);
  const person = turnPerson(turn.facts);
  if (person === null) return toolResult(stoppedOutput("not_started_by_person"));
  const eligible = eligibleDevices(turn.facts, await loadPersonDevices(db, ctx.tenant_id, person));
  const picked = pickDevice(eligible, spec.capability, text(input, "device_id"));
  if (!picked.ok) return toolResult(stoppedOutput(picked.reason));
  const device_id = picked.device.device_id;
  const source = turnRunSource(turn.facts, person);
  const refusal = localAgenticRefusal(source);
  if (refusal !== null) return toolResult(stoppedOutput("not_started_by_person", refusal));
  const owner =
    turn.task_run_id !== null
      ? { kind: "task_run" as const, id: turn.task_run_id }
      : { kind: "conversation" as const, id: ctx.conversation_id };
  const continued = text(input, "continue_from");
  if (continued !== null)
    return toolResult(
      await readOn(db, {
        spec,
        device: { tenant_id: ctx.tenant_id, device_id },
        owner,
        call_id: continued,
        offset: typeof input.offset === "number" ? input.offset : 0,
      }),
    );
  const covering = await coverJob(db, ctx, turn, now);
  if (!covering) return toolResult(stoppedOutput("not_started_by_person"));
  const allowances = await activeAllowances(db, ctx.tenant_id, device_id);
  const job = { ...covering.job, device: personalBoundary(allowances) };
  const steps = await loadDeviceSteps(db, {
    tenant_id: ctx.tenant_id,
    conversation_id: ctx.conversation_id,
    capability: spec.capability,
    since: job.started_at,
    except_call: tool_call_id,
  });
  const deviceConnector = await findConnectorRowBySlug(
    db,
    ctx.tenant_id,
    deviceConnectorSlug(device_id, spec.capability),
    "prod",
  );
  const workspaceRule = await resolveExternalPolicy(db, ctx.tenant_id, {
    device_area: `local_${spec.capability}`,
    connector_id: deviceConnector?.id ?? null,
    driver_operation: spec.kind,
    task_id: turn.task_id,
    workflow_id: ctx.workflow_id,
  });
  const askBeforeWrite =
    workspaceRule?.mode === "allow"
      ? await askBeforeWritingFor(db, ctx, false)
      : ctx.ask_before_writing === true;
  const partition = browserPartition(
    turn.task_id !== null
      ? { kind: "task", id: turn.task_id }
      : {
          kind: "chat",
          id: ctx.conversation_id,
          tenant_id: ctx.tenant_id,
          user_id: person,
          device_id,
        },
  );
  if (isVaultTool(spec.name)) {
    return await executeVaultTool(db, {
      spec,
      ctx: { ...ctx, ask_before_writing: workspaceRule?.mode === "ask" || askBeforeWrite },
      input,
      device_id,
      source,
      partition,
      owner,
      tool_call_id,
      task_run_id: turn.task_run_id,
      task_id: turn.task_id,
      request: covering.request,
      job,
      message_id: covering.message_id,
      steps,
      now,
    });
  }
  const resolved = resolveRef(spec, input, steps);
  if ("ok" in resolved) return toolResult(resolved);
  const attempt = attemptKey(spec, input, resolved.element);
  if (isStuck(steps, attempt)) return toolResult(stoppedOutput("no_progress"));
  const assembled = assembleDeviceStep({
    tool: spec,
    input,
    job_id: job.id,
    element: resolved.element,
    page_origin: resolved.page_origin,
    app: resolved.app,
    filled: filledValues(steps),
    named_urls: covering.facts.urls,
  });
  const args = parseCommandArgs(
    spec.kind,
    commandArgsOf(spec, input, {
      partition,
      window_id: resolved.window_id,
      state_hash: resolved.state_hash,
    }),
  );
  if (!args.ok)
    return { ok: false, error_code: args.code, message: args.issues.join("; ") || spec.kind };
  const latest = latestPageStep(steps);
  const page_before =
    spec.capability === "browser" && latest?.snapshot_id && latest.device_id === device_id
      ? conversationCommandId({
          owner_kind: owner.kind,
          owner_id: owner.id,
          tool_call_id: latest.snapshot_id,
        })
      : null;
  const filled: FilledValue[] = filledBy(spec, input, resolved.element);
  const pending: PendingDeviceCommand = {
    tool: spec.name,
    device_id,
    command_id: conversationCommandId({ owner_kind: owner.kind, owner_id: owner.id, tool_call_id }),
    kind: spec.kind,
    args: args.args,
    owner,
    source,
    ref: resolved.ref,
    element: resolved.element,
    partition: spec.capability === "browser" ? partition : null,
    filled,
    ...(assembled.step.phase === "commit"
      ? { step_signature: deviceSignature(assembled.step) }
      : {}),
    ...(attempt ? { attempt } : {}),
    ...(page_before ? { page_before } : {}),
  };
  const decision = decideDeviceTool({
    request: covering.request,
    job: { ...job, uncertain_signatures: uncertainSignatures(steps) },
    assembled,
    workspace_ask: workspaceRule?.mode === "ask",
    ask_before_writing: askBeforeWrite,
    now,
  });
  if (decision.decision === "refuse")
    return toolResult(stoppedOutput(decision.reason, decision.detail ?? null));
  if (isHandoverTool(spec.name)) {
    const website = spec.capability === "browser" ? resolved.page_origin : null;
    if (spec.capability === "browser" && !pageWasOpened(steps))
      return toolResult(stoppedOutput("no_page_open"));
    if (handoverDeclined(steps, spec.name, website))
      return toolResult(stoppedOutput("handover_declined"));
    return await waitForPerson(db, ctx, {
      tool_call_id,
      pending,
      card: {
        device_id,
        capability: spec.capability === "browser" ? "browser" : "computer",
        reason: String(input.reason),
        website,
      },
      now,
    });
  }
  if (decision.decision === "ask") {
    const locale = await languageFor(ctx.tenant_id, db, ctx.locale);
    const target = confirmationTarget(spec.name, assembled.step, locale, {
      role: resolved.element?.role ?? null,
      key: spec.name === "browser_press" && input.action === "key" ? text(input, "key") : null,
    });
    const question = confirmationQuestion(locale, target);
    const ask = askReasonFields(
      decision.reason,
      "detail" in decision ? (decision.detail ?? null) : null,
    );
    await recordPendingCommand(db, ctx.tenant_id, tool_call_id, pending);
    const requested = await requestLocalConfirmation(db, {
      tenant_id: ctx.tenant_id,
      conversation_id: ctx.conversation_id,
      tool_call_id,
      parent_message_id: ctx.assistant_message_id ?? null,
      actor_id: ctx.actor_id,
      tool: spec.name,
      args: input,
      question,
      device: {
        device_id,
        capability: spec.capability,
        target,
        command_id: pending.command_id,
        binding_hash: bindingHash({ device_id, kind: spec.kind, args: args.args, target }),
      },
      ask,
      requested_at: now,
      limits: [],
    });
    if (!requested.ok) return elicitationRefusalResult(requested.reason);
    const data = {
      pending: true,
      status: "awaiting_confirmation",
      elicitation_id: requested.elicitation_id,
      deadline_at: requested.confirmation.deadline_at,
      ask_reason: decision.reason,
    };
    return {
      ok: true,
      data,
      pause: {
        tool_name: "ask_user_confirm",
        summary: question,
        elicitation_id: requested.elicitation_id,
        input: {
          kind: LOCAL_CONFIRMATION_KIND,
          question,
          target: { tool: spec.name, args: input },
          device: requested.confirmation,
          ...ask,
          expires_at: requested.confirmation.deadline_at,
        },
      },
    };
  }
  if (decision.by === "request") {
    await recordPersonCover({
      db,
      tenant_id: ctx.tenant_id,
      conversation_id: ctx.conversation_id,
      tool_call_id,
      tool: spec.name,
      actor_id: ctx.actor_id,
      cover: {
        instruction_covered: true,
        rule_covered: false,
        record: {
          ran_without_asking: true,
          rule: "user_instruction",
          bound_action: boundView(spec.name, assembled.step),
          because: decision.because,
          rule_id: null,
          ask_reason: null,
          message_id: decision.because?.message_id ?? covering.message_id,
          ...(decision.signature ? { signature: decision.signature } : {}),
          job_id: job.id,
        },
      },
      resolved_rule: "user_instruction",
      proceeded: true,
    });
  }
  return toolResult(
    await dispatchPending(db, {
      tenant_id: ctx.tenant_id,
      tool_call_id,
      pending,
      signal: ctx.abortSignal ?? new AbortController().signal,
      recheck: false,
    }),
  );
}
