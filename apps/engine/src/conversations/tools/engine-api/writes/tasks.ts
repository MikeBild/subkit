import { TASK_TOOL_CONTRACTS } from "../../../../api/operations/task-tool-contract.ts";
import { toConversationTool } from "../../../../api/operations/tool.ts";
import type { ConversationTool } from "../../index.ts";
import { lazyTaskTool, outsideTaskRun, taskOperations, taskRunOperations } from "../tasks.ts";
import { saveTaskTool } from "./save-task.ts";

export const runTaskTool: ConversationTool = outsideTaskRun(
  lazyTaskTool(
    TASK_TOOL_CONTRACTS.run_task,
    async () => toConversationTool((await taskRunOperations()).startTaskRunOperation),
    { visible_when_readonly: true },
  ),
);

export const abortTaskRunTool: ConversationTool = outsideTaskRun(
  lazyTaskTool(
    TASK_TOOL_CONTRACTS.abort_task_run,
    async () => toConversationTool((await taskRunOperations()).abortTaskRunOperation),
    { visible_when_readonly: true },
  ),
);

export const pauseTaskTool: ConversationTool = outsideTaskRun(
  lazyTaskTool(
    TASK_TOOL_CONTRACTS.pause_task,
    async () => toConversationTool((await taskOperations()).pauseTaskOperation),
    { visible_when_readonly: true },
  ),
);

export const resumeTaskTool: ConversationTool = outsideTaskRun(
  lazyTaskTool(
    TASK_TOOL_CONTRACTS.resume_task,
    async () => toConversationTool((await taskOperations()).resumeTaskOperation),
    { visible_when_readonly: true },
  ),
);

export { saveTaskTool } from "./save-task.ts";

export const taskWriteTools: ConversationTool[] = [
  runTaskTool,
  abortTaskRunTool,
  pauseTaskTool,
  resumeTaskTool,
  saveTaskTool,
];
