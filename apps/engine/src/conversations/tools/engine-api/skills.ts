import {
  fetchSkillResource,
  getSkillOperation,
  listSkillsOperation,
  previewSkillOperation,
  toConversationTool,
} from "../../../api/index.ts";
import type { ConversationTool } from "../index.ts";

export const listAllSkillsTool: ConversationTool = toConversationTool(listSkillsOperation);

export const getSkillTool: ConversationTool = toConversationTool(getSkillOperation);

export const skillReadTools: ConversationTool[] = [
  listAllSkillsTool,
  getSkillTool,
  toConversationTool(previewSkillOperation),
  toConversationTool(fetchSkillResource),
];
