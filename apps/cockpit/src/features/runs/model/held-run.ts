import type { components } from "@cli-core/engine-api/openapi";

type AuthorityEnvironments = components["schemas"]["WorkflowDetail"]["authority_environments"];

export type HeldRunResolution = "send" | "run" | "confirm";

export function heldRunResolution(
  run: { execution_environment: "dev" | "prod"; workflow_version_id: string | null },
  workflow: { current_version_id: string | null; authority_environments?: AuthorityEnvironments },
): HeldRunResolution {
  const current = workflow.current_version_id;
  const environments = workflow.authority_environments;
  const covers = (environment: "dev" | "prod") => {
    const entry = environments?.[environment];
    return Boolean(entry?.ready_for_new_run && current && entry.workflow_version_id === current);
  };
  if (run.workflow_version_id === current && covers(run.execution_environment)) return "send";
  return covers("prod") || covers("dev") ? "run" : "confirm";
}
