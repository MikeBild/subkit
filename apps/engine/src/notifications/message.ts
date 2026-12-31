import { clipGraphemes } from "@shared/clip-graphemes.ts";
import {
  NOTIFICATION_COPY,
  type NotificationCopy,
  slackDecisionCopy,
} from "../chat/public/decision-copy.ts";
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
    case "connector.oauth.callback_failed":
      return { title: copy.signInFailed(name) };
    case "patch.proposed":
      return { title: copy.fixProposed(name) };
    case "patch.applied":
      return { title: copy.fixApplied(name) };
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

export function subjectPath(event: NotificationEvent): string | null {
  for (const [key, path] of [
    ["task_id", (id: string) => `/cockpit/tasks/${id}`],
    ["execution_id", (id: string) => `/cockpit/runs/${id}`],
    ["connector_id", (id: string) => `/cockpit/connectors/${id}`],
    ["workflow_id", (id: string) => `/cockpit/workflows/${id}`],
  ] as const) {
    const id = field(event.payload, key);
    if (id && UUID.test(id)) return path(id);
  }
  return null;
}

export function remedyPath(event: NotificationEvent): string | null {
  return field(event.payload?.remedy, "href");
}

export function notificationText(
  event: NotificationEvent,
  p: { name: string | null; locale: "de" | "en"; link: string | null },
): string | null {
  const message = describe(event, plainName(p.name), p.locale);
  if (!message) return null;
  return [message.title, message.reason, p.link].filter(Boolean).join("\n");
}
