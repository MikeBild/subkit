import type { StepDef } from "../workflows/index.ts";

export function hasSecretOutputs(step: StepDef): boolean {
  if (step.kind !== "request") return false;
  const outputs = (step as { outputs?: Record<string, { secret?: boolean } | undefined> }).outputs;
  return Object.values(outputs ?? {}).some((output) => output?.secret === true);
}
