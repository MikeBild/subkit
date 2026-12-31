import { clipGraphemes } from "@shared/clip-graphemes.ts";
import { and, eq } from "drizzle-orm";
import { absoluteLink, safeCockpitPath, tenantLanguage } from "../chat/index.ts";
import { slackDecisionCopy } from "../chat/public/decision-copy.ts";
import type { Db } from "../db/client.ts";
import { tasks, workflows } from "../db/schema/index.ts";
import { NOTIFICATION_COPY, type NotificationCopy } from "./i18n/messages.ts";
import type { NotificationEvent } from "./matcher.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REASON_CODE = /^[a-z][a-z0-9_.:-]{1,80}$/;
const NAME_MAX = 80;

interface Message {
  title: string;
  reason?: string | null;
}

function field(source: unknown, key: string): string | null {
  const value =
    source && typeof source === "object" ? (source as Record<string, unknown>)[key] : null;
  return typeof value === "string" && value ? value : null;
}

function plainName(name: string | null): string | null {
  const plain = name?.replace(/[<>\s]+/g, " ").trim();
  return plain ? clipGraphemes(plain, NAME_MAX) : null;
}

async function subjectName(db: Db, event: NotificationEvent): Promise<string | null> {
  const { payload, tenant_id } = event;
  const stated = field(payload, "workflow_name") ?? field(payload, "task_name");
  if (stated) return stated;
  const task_id = field(payload, "task_id");
  if (event.type.startsWith("task_run.") && task_id && UUID.test(task_id)) {
    const [task] = await db
      .select({ name: tasks.name })
      .from(tasks)
      .where(and(eq(tasks.tenant_id, tenant_id), eq(tasks.id, task_id)))
      .limit(1);
    return task?.name ?? null;
  }
  if (event.type.startsWith("connector.")) return field(payload, "connector_slug");
  const workflow_id = event.workflow_id ?? field(payload, "workflow_id");
  if (!workflow_id || !UUID.test(workflow_id)) return event.workflow_slug ?? null;
  const [workflow] = await db
    .select({ name: workflows.name })
    .from(workflows)
    .where(and(eq(workflows.tenant_id, tenant_id), eq(workflows.id, workflow_id)))
    .limit(1);
  return workflow?.name ?? null;
}

function failureCode(payload: NotificationEvent["payload"], copy: NotificationCopy): string | null {
  const code = field(payload?.failure, "error_code");
  return code && REASON_CODE.test(code) ? copy.reasonCode(code) : null;
}

function describe(
  event: NotificationEvent,
  name: string | null,
  locale: "de" | "en",
): Message | null {
  const copy = NOTIFICATION_COPY[locale];
  const decisions = slackDecisionCopy(locale);
  const { payload = null } = event;
  switch (event.type) {
    case "execution.failed":
      return { title: copy.runFailed(name), reason: failureCode(payload, copy) };
    case "execution.refused":
      return { title: copy.runRefused(name), reason: failureCode(payload, copy) };
    case "execution.aborted":
      return { title: copy.runStopped(name) };
    case "execution.timed_out":
      return { title: copy.runTimedOut(name) };
    case "execution.succeeded":
      return { title: copy.runFinished(name) };
    case "workflow.updated":
      return { title: copy.workflowChanged(name) };
    case "workflow.approval_expiring":
      return { title: decisions.workflowApprovalTitle(name) };
    case "schedule.auto_paused":
      return { title: copy.schedulePaused(name) };
    case "task.grant_expiring":
      return { title: copy.grantExpiring(name) };
    case "task_run.started":
      return { title: copy.taskStarted(name) };
    case "task_run.completed":
      return { title: copy.taskDone(name) };
    case "task_run.result_ready":
      return { title: decisions.resultReadyTitle(name) };
    case "task_run.waiting": {
      const waiting = field(payload, "waiting_reason");
      if (waiting === "approval") return { title: decisions.heldRunTitle(name) };
      if (waiting === "question") return { title: copy.taskQuestion(name) };
      if (waiting === "budget") return { title: copy.taskBudget(name) };
      if (waiting === "ai_access") return { title: copy.taskAiAccess(name) };
      return { title: copy.taskOnHold(name) };
    }
    case "task_run.failed": {
      const code = field(payload, "failure_code");
      const reason =
        code && Object.hasOwn(copy.taskFailure, code)
          ? copy.taskFailure[code as keyof typeof copy.taskFailure]
          : null;
      return { title: copy.taskFailed(name), reason };
    }
    case "connector.auth_failed":
      return { title: copy.connectorSignIn(name) };
    case "connector.health_changed":
      return {
        title:
          field(payload, "to_state") === "ok"
            ? copy.connectorWorks(name)
            : copy.connectorProblem(name),
      };
    default:
      return null;
  }
}

function cockpitPath(event: NotificationEvent): string | null {
  const remedy = safeCockpitPath(field(event.payload?.remedy, "href"));
  if (remedy) return remedy;
  for (const [key, page] of [
    ["task_id", "tasks"],
    ["execution_id", "runs"],
    ["connector_id", "connectors"],
    ["workflow_id", "workflows"],
  ] as const) {
    const id = field(event.payload, key);
    if (id && UUID.test(id)) return `/cockpit/${page}/${id}`;
  }
  return null;
}

export async function notificationText(
  db: Db,
  event: NotificationEvent,
  publicBaseUrl: string,
): Promise<string | null> {
  const locale = await tenantLanguage(db, event.tenant_id);
  const message = describe(event, plainName(await subjectName(db, event)), locale);
  if (!message) return null;
  return [message.title, message.reason, absoluteLink(publicBaseUrl, cockpitPath(event))]
    .filter(Boolean)
    .join("\n");
}
