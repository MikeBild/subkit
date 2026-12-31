import {
  cancelExecutionOperation,
  getExecutionOperation,
  listExecutionsOperation,
} from "../../../api/operations/executions.ts";
import { toConversationTool } from "../../../api/operations/tool.ts";
import type { ConversationTool } from "../index.ts";
import { withTaskRunFallback } from "../task-run-fallback.ts";

export const listExecutionsTool: ConversationTool = toConversationTool(listExecutionsOperation);

export const getExecutionTool: ConversationTool = withTaskRunFallback(
  {
    ...toConversationTool(getExecutionOperation),
    external_output: "workflow",
  },
  "id",
);

export const abortExecutionTool: ConversationTool = {
  ...toConversationTool(cancelExecutionOperation),
  visible_when_readonly: true,
};

export const executionReadTools: ConversationTool[] = [listExecutionsTool, getExecutionTool];
