export const WORKFLOW_COLLECTION_STATES = ["needs", "on", "off"] as const;

export type WorkflowCollectionState = (typeof WORKFLOW_COLLECTION_STATES)[number];

export const WORKFLOW_STATE_DESCRIPTION =
  "Coarse state derived from operating_status and the effective trigger. `needs`: failing, waiting_approval, waiting_connector, repair_required or unapproved. `on`: active with an active schedule or webhook. `off`: stopped, disabled, unknown, or active but only started on demand (request trigger) or with a paused, held or unbound trigger.";

export const TASK_COLLECTION_STATES = ["needs", "on", "paused"] as const;

export type TaskCollectionState = (typeof TASK_COLLECTION_STATES)[number];

export const TASK_STATE_DESCRIPTION =
  "Coarse state, in this precedence. `paused`: the task is paused. `needs`: the latest run failed, waits for an answer or approval, or has a result to confirm, or the next start is held for a missing or expired permission grant or missing AI access. `on`: every other active task.";

export const INTAKE_ITEM_STATES = ["collected", "reviewing", "admitted", "discarded"] as const;

export const INTAKE_LIST_MAX_LIMIT = 200;

export const INTAKE_SOURCE_DESCRIPTION =
  "Host of the clip's source address, lowercased and without a leading `www.` (e.g. `heise.de`). Items without a source address have no source.";

export const INVALID_CURSOR_HINT =
  "Omit cursor for the first page; for later pages pass the previous next_cursor verbatim with the same q, filters, sort and order.";
