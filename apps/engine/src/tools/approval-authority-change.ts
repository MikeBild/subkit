import type { Db } from "../db/client.ts";
import { logger } from "../logging/index.ts";
import { type AuthorityChange, readPendingAuthorityChange } from "../workflows/authority-change.ts";

const WORKFLOW_TOOL_PREFIX = "wf_";

function requestedWorkflow(tool: string, args: Record<string, unknown>): string | null {
  if (tool === "run_workflow")
    return typeof args.workflow === "string" && args.workflow.length > 0 ? args.workflow : null;
  return tool.startsWith(WORKFLOW_TOOL_PREFIX) ? tool.slice(WORKFLOW_TOOL_PREFIX.length) : null;
}

function requestedEnvironment(
  args: Record<string, unknown>,
  execution_mode: "dev" | "prod" | null,
): "dev" | "prod" | null {
  return args.environment === "dev" || args.environment === "prod"
    ? args.environment
    : execution_mode;
}

export async function captureAuthorityChange(input: {
  readonly db: Db;
  readonly tenant_id: string;
  readonly tool: string;
  readonly args: Record<string, unknown>;
  readonly execution_mode: "dev" | "prod" | null;
}): Promise<AuthorityChange | null> {
  const workflow = requestedWorkflow(input.tool, input.args);
  if (!workflow) return null;
  try {
    return await readPendingAuthorityChange(input.db, {
      tenant_id: input.tenant_id,
      workflow,
      environment: requestedEnvironment(input.args, input.execution_mode),
    });
  } catch (error) {
    logger.warn({
      module: "tools",
      action: "approval.authority_change_unresolved",
      msg: "could not read how the workflow version grew beyond its last approval; the approval shows no comparison",
      tenant_id: input.tenant_id,
      tool: input.tool,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
