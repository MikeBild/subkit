import { unsetWriteInputs } from "./run-input.ts";
import type { WorkflowDef } from "./types.ts";

export const SCHEDULE_INPUT_MISSING = "schedule_input_missing";
export const SCHEDULE_TRIGGER_STEP = "trigger";

export interface ScheduleInputGap {
  step_id: typeof SCHEDULE_TRIGGER_STEP;
  code: typeof SCHEDULE_INPUT_MISSING;
  instruction: string;
  paths: string[];
}

function requiredInputs(schema: unknown): string[] {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return [];
  const required = (schema as { required?: unknown }).required;
  return Array.isArray(required)
    ? required.filter((name): name is string => typeof name === "string")
    : [];
}

export function declaredScheduleInputGaps(
  definition: Pick<WorkflowDef, "steps" | "input_schema" | "trigger">,
): ScheduleInputGap[] {
  if (definition.trigger?.kind !== "schedule") return [];
  const required = requiredInputs(definition.input_schema);
  const unset = unsetWriteInputs(definition, {}).map((entry) => entry.input);
  const paths = [...new Set([...required, ...unset])].map((name) => `$input.${name}`);
  if (paths.length === 0) return [];
  return [
    {
      step_id: SCHEDULE_TRIGGER_STEP,
      code: SCHEDULE_INPUT_MISSING,
      paths,
      instruction:
        `The declared schedule starts every run without input, but the workflow needs ${paths.map((path) => `\`${path}\``).join(", ")}. ` +
        "Every scheduled run would stop for missing input. Give each of these inputs a default in `input_schema` and drop it from `required`, " +
        "or write the fixed value into the steps, or remove the schedule trigger and create a schedule that supplies the input.",
    },
  ];
}
