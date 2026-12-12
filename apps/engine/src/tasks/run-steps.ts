import { z } from "@hono/zod-openapi";
import { listRecordedToolCalls } from "../conversations/public/lifecycle.ts";
import type { Executor } from "../db/index.ts";
import type { TaskRun } from "./types.ts";

export const TASK_RUN_STEPS_MAX = 60;
export const TASK_RUN_STEP_INPUT_MAX_CHARS = 4000;

const WORKFLOW_TOOL_PREFIX = "wf_";

const BOOKKEEPING_TOOLS: ReadonlySet<string> = new Set([
  "inspect_playbook",
  "update_playbook",
  "load_skill",
  "list_skills",
  "find_skill",
  "get_skill",
  "schedule_task_check",
  "cannot_help",
  "ask_user_choice",
  "ask_user_confirm",
  "ask_user_form",
  "ask_user_multi",
  "ask_user_text",
]);

export const TaskRunStepSchema = z
  .object({
    tool: z.string(),
    workflow_slug: z.string().nullable(),
    input: z.record(z.string(), z.unknown()).nullable(),
    input_truncated: z.boolean(),
    outcome: z.string().nullable(),
    at: z.string().datetime({ offset: true }),
  })
  .openapi("TaskRunStep");

export type TaskRunStep = z.infer<typeof TaskRunStepSchema>;

function workflowSlugOf(tool: string, input: Record<string, unknown> | null): string | null {
  if (tool.startsWith(WORKFLOW_TOOL_PREFIX)) return tool.slice(WORKFLOW_TOOL_PREFIX.length) || null;
  if (tool !== "run_workflow" || !input) return null;
  const slug = input.workflow;
  return typeof slug === "string" && slug ? slug : null;
}

function boundedInput(raw: unknown): Pick<TaskRunStep, "input" | "input_truncated"> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    return { input: null, input_truncated: false };
  const input = raw as Record<string, unknown>;
  if (JSON.stringify(input).length <= TASK_RUN_STEP_INPUT_MAX_CHARS)
    return { input, input_truncated: false };
  return { input: null, input_truncated: true };
}

export async function readTaskRunSteps(
  db: Executor,
  tenant_id: string,
  run: Pick<TaskRun, "conversation_id">,
): Promise<TaskRunStep[]> {
  if (!run.conversation_id) return [];
  const rows = await listRecordedToolCalls(db, tenant_id, run.conversation_id);
  return rows
    .filter((row) => !BOOKKEEPING_TOOLS.has(row.tool))
    .slice(0, TASK_RUN_STEPS_MAX)
    .map((row) => {
      const bounded = boundedInput(row.input);
      return {
        tool: row.tool,
        workflow_slug: workflowSlugOf(row.tool, bounded.input),
        ...bounded,
        outcome: row.outcome,
        at: row.created_at.toISOString(),
      };
    });
}
