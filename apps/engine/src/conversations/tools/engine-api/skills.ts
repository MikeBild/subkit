import {
  createSkillOperation,
  fetchSkillResource,
  getSkillOperation,
  listSkillsOperation,
  previewSkillOperation,
  publishSkillOperation,
  reviseSkillOperation,
} from "../../../api/operations/skill-tools.ts";
import { toConversationTool } from "../../../api/operations/tool.ts";
import type { ConversationTool } from "../index.ts";

export const listAllSkillsTool: ConversationTool = toConversationTool(listSkillsOperation);

export const getSkillTool: ConversationTool = toConversationTool(getSkillOperation);

export const skillReadTools: ConversationTool[] = [
  listAllSkillsTool,
  getSkillTool,
  toConversationTool(previewSkillOperation),
  toConversationTool(fetchSkillResource),
];

export const skillAuthoringTools: ConversationTool[] = [
  toConversationTool(createSkillOperation),
  toConversationTool(reviseSkillOperation),
  toConversationTool(publishSkillOperation),
].map((tool) => ({ ...tool, authoring_only: true, visible_when_readonly: true }));
