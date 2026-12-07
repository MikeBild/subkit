import type { LanguageModelV3ToolCall } from "@ai-sdk/provider";
import {
  CONNECTOR_AUTHORING_SKILL,
  lockedToolsBySkill,
  WORKFLOW_AUTHORING_SKILL,
} from "../tools/authoring-palette.ts";

const FOCUS_BY_SKILL: Readonly<Record<string, "workflow" | "connector">> = {
  [WORKFLOW_AUTHORING_SKILL]: "workflow",
  [CONNECTOR_AUTHORING_SKILL]: "connector",
};

export const SWITCH_AUTHORING_FOCUS = "switch_authoring_focus";

export function authoringFocusSkill(toolCall: LanguageModelV3ToolCall): string | null {
  if (toolCall.toolName !== SWITCH_AUTHORING_FOCUS) return null;
  const { focus } = JSON.parse(String(toolCall.input)) as { focus?: string };
  return focus === "connector" ? CONNECTOR_AUTHORING_SKILL : WORKFLOW_AUTHORING_SKILL;
}

export function authoringFocusRepair(
  toolCall: LanguageModelV3ToolCall,
  tools: Readonly<Record<string, unknown>>,
): LanguageModelV3ToolCall | null {
  if (Object.hasOwn(tools, toolCall.toolName)) return null;
  if (!Object.hasOwn(tools, SWITCH_AUTHORING_FOCUS)) return null;
  const locked = lockedToolsBySkill(new Set()).find(
    ({ skill, tools: names }) => FOCUS_BY_SKILL[skill] && names.includes(toolCall.toolName),
  );
  const focus = locked ? FOCUS_BY_SKILL[locked.skill] : undefined;
  if (!focus) return null;
  return { ...toolCall, toolName: SWITCH_AUTHORING_FOCUS, input: JSON.stringify({ focus }) };
}
