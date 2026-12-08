import type { ConversationTool, ToolContext, ToolResult } from "./index.ts";

export const TASK_RUN_NOT_EXECUTION = "task_run_not_execution";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function errorCodeOf(result: ToolResult): string | null {
  if (result.ok) return null;
  if (typeof result.error_code === "string") return result.error_code;
  const data = result.data as { error_code?: unknown } | undefined;
  return typeof data?.error_code === "string" ? data.error_code : null;
}

function isNotFound(result: ToolResult): boolean {
  const code = errorCodeOf(result);
  return code !== null && /not_found$/.test(code);
}

export async function taskRunInsteadOfExecution(
  ctx: ToolContext,
  id: unknown,
): Promise<ToolResult | null> {
  if (typeof id !== "string" || !UUID.test(id) || !ctx.principal) return null;
  const { getTaskRun } = await import("../../tasks/index.ts");
  const run = await getTaskRun(
    { tenant_id: ctx.tenant_id, principal: ctx.principal, task_run_id: id },
    ctx.db,
  );
  if (!run) return null;
  return {
    ok: false,
    error_code: TASK_RUN_NOT_EXECUTION,
    message: `${id} is a task run, not a workflow execution. Read it with get_task_run: its \`steps\` list the tools the run called in order.`,
    data: {
      error_code: TASK_RUN_NOT_EXECUTION,
      task_run_id: id,
      task_id: run.task_id,
      next_best_actions: ["get_task_run"],
    },
  };
}

export function withTaskRunFallback(tool: ConversationTool, idArg: string): ConversationTool {
  return {
    ...tool,
    async execute(ctx, args) {
      const result = await tool.execute(ctx, args);
      if (!isNotFound(result)) return result;
      const id = (args as Record<string, unknown> | null | undefined)?.[idArg];
      return (await taskRunInsteadOfExecution(ctx, id)) ?? result;
    },
  };
}
