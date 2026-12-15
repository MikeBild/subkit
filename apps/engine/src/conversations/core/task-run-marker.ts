import type { TaskRunMarker } from "../types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuidList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((id): id is string => typeof id === "string" && UUID_RE.test(id)))];
}

const NIL_UUID = "00000000-0000-0000-0000-000000000000";

export function normalizeTaskRunMarker(raw: unknown): TaskRunMarker | null {
  if (
    !isRecord(raw) ||
    raw.sealed !== undefined ||
    typeof raw.task_id !== "string" ||
    !UUID_RE.test(raw.task_id) ||
    typeof raw.task_run_id !== "string" ||
    !UUID_RE.test(raw.task_run_id) ||
    (raw.environment !== "dev" && raw.environment !== "prod")
  )
    return null;
  return {
    task_id: raw.task_id,
    task_run_id: raw.task_run_id,
    environment: raw.environment,
    workflow_ids: uuidList(raw.workflow_ids),
    connector_ids: uuidList(raw.connector_ids),
    web_search: raw.web_search === true,
    ...(raw.unattended === true ? { unattended: true as const } : {}),
  };
}

export function storedTaskRunMarker(session: Record<string, unknown>): TaskRunMarker | null {
  if (session.task_run === undefined) return null;
  return (
    normalizeTaskRunMarker(session.task_run) ?? {
      task_id: NIL_UUID,
      task_run_id: NIL_UUID,
      environment: "dev",
      workflow_ids: [],
      connector_ids: [],
      web_search: false,
      sealed: true,
    }
  );
}

export function getTaskRunMarker(draft: unknown): TaskRunMarker | null {
  return isRecord(draft) && isRecord(draft.session) ? storedTaskRunMarker(draft.session) : null;
}
