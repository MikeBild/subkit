import {
  TASK_TOOL_CONTRACTS,
  type TaskToolContract,
} from "../../../api/operations/task-tool-contract.ts";
import { toConversationTool } from "../../../api/operations/tool.ts";
import { getTaskRunMarker } from "../../core/draft.ts";
import type { ConversationTool, ToolResult } from "../index.ts";

type TaskToolFlags = Partial<Pick<ConversationTool, "visible_when_readonly">>;

export function lazyTaskTool(
  contract: TaskToolContract,
  load: () => Promise<ConversationTool>,
  flags: TaskToolFlags = {},
): ConversationTool {
  let loaded: Promise<ConversationTool> | null = null;
  const loadOnce = () => {
    loaded ??= load();
    return loaded;
  };
  return {
    name: contract.name,
    description: contract.description,
    inputSchema: contract.input,
    category: contract.category,
    permission: contract.permission,
    ...flags,
    async precheck(ctx, args) {
      const tool = await loadOnce();
      return tool.precheck ? tool.precheck(ctx, args) : { ok: true };
    },
    execute(ctx, args) {
      return loadOnce().then((tool) => tool.execute(ctx, args));
    },
  };
}

export const TASK_TOOL_INSIDE_RUN: ToolResult = {
  ok: false,
  error_code: "task_tool_unavailable_in_run",
  message:
    "Tasks cannot be started, stopped, paused, resumed or saved from inside a task run. Open a normal chat for that.",
};

export const TASK_TOOLS_OUTSIDE_RUN: ReadonlySet<string> = new Set([
  "run_task",
  "abort_task_run",
  "pause_task",
  "resume_task",
  "save_task",
]);

export function outsideTaskRun(tool: ConversationTool): ConversationTool {
  return {
    ...tool,
    async precheck(ctx, args) {
      if (getTaskRunMarker(ctx.getDraft())) return { ok: false, result: TASK_TOOL_INSIDE_RUN };
      return tool.precheck ? tool.precheck(ctx, args) : { ok: true };
    },
    async execute(ctx, args) {
      if (getTaskRunMarker(ctx.getDraft())) return TASK_TOOL_INSIDE_RUN;
      return tool.execute(ctx, args);
    },
  };
}

export const taskOperations = () => import("../../../api/operations/tasks.ts");
export const taskRunOperations = () => import("../../../api/operations/task-runs.ts");

export const listTasksTool: ConversationTool = lazyTaskTool(
  TASK_TOOL_CONTRACTS.list_tasks,
  async () => toConversationTool((await taskOperations()).listTasksOperation),
);

export const findTaskTool: ConversationTool = lazyTaskTool(
  TASK_TOOL_CONTRACTS.find_task,
  async () => toConversationTool((await taskOperations()).findTaskOperation),
);

export const getTaskTool: ConversationTool = lazyTaskTool(TASK_TOOL_CONTRACTS.get_task, async () =>
  toConversationTool((await taskOperations()).getTaskOperation),
);

export const getTaskRunTool: ConversationTool = lazyTaskTool(
  TASK_TOOL_CONTRACTS.get_task_run,
  async () => toConversationTool((await taskRunOperations()).getTaskRunOperation),
);

export const taskReadTools: ConversationTool[] = [
  listTasksTool,
  findTaskTool,
  getTaskTool,
  getTaskRunTool,
];
