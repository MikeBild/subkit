import { describeUnsetWriteInputs, unsetWriteInputs } from "./run-input.ts";

export const DESTINATION_MISSING_CODE = "workflow_destination_missing";

export function assertScheduledDestinationsSet(definition: {
  steps?: readonly unknown[];
  input_schema?: unknown;
  trigger?: { kind?: unknown } | undefined;
}): void {
  if (definition.trigger?.kind !== "schedule") return;
  const unset = unsetWriteInputs(definition, {});
  if (unset.length === 0) return;
  throw Object.assign(new Error(describeUnsetWriteInputs(unset)), {
    code: DESTINATION_MISSING_CODE,
    details: { unset_inputs: unset },
  });
}

export function refuseUnboundEffect(
  definition: Parameters<typeof assertScheduledDestinationsSet>[0],
): never {
  assertScheduledDestinationsSet(definition);
  throw Object.assign(
    new Error("the workflow requires concrete-run review for an unbound or unavailable effect"),
    { code: "authority_effect_unbound" },
  );
}
