import { detectFalseToolAbsence } from "../../llm/critic/tool-absence.ts";

export interface ToolHallucinatedAbsenceVerdict {
  hallucinated: boolean;
  toolName: string | null;
  capability: string | null;
}

export interface ToolHallucinatedAbsenceInput {
  assistantText: string;
  palette: ReadonlySet<string>;
}

export function detectToolHallucinatedAbsence(
  input: ToolHallucinatedAbsenceInput,
): ToolHallucinatedAbsenceVerdict {
  const found = detectFalseToolAbsence(input.assistantText, input.palette);
  return found
    ? { hallucinated: true, toolName: found.tool, capability: found.capability }
    : { hallucinated: false, toolName: null, capability: null };
}
