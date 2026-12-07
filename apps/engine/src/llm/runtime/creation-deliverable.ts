import { isQuestionTool } from "./permitted-remedy.ts";

export type CreationKind = "workflow" | "agent" | "connector";

const TRIAL_TOOLS: Record<CreationKind, ReadonlySet<string>> = {
  workflow: new Set(["dry_run_workflow"]),
  agent: new Set(["dry_run_workflow", "dry_run_step", "run_workflow", "run_task"]),
  connector: new Set(["probe_connector_draft", "test_connector"]),
};

const SAVE_TOOLS: Record<CreationKind, string | null> = {
  workflow: null,
  agent: "save_task",
  connector: null,
};

export const CREATION_DONE_TOOLS: Record<CreationKind, readonly string[]> = {
  workflow: ["dry_run_workflow", "save_workflow_draft"],
  agent: ["save_task", "run_task"],
  connector: ["probe_connector_draft", "save_connector_draft", "test_connector"],
};

export const CREATION_STAGE_TOOLS: Record<CreationKind, ReadonlySet<string>> = {
  workflow: new Set(),
  agent: new Set(["save_task", "ai_connection_status"]),
  connector: new Set(),
};

export const CREATION_REQUIRED_TOOL: Record<CreationKind, string> = {
  workflow: "dry_run_workflow",
  agent: "save_task",
  connector: "probe_connector_draft",
};

export const CREATION_CONTINUE_NUDGE: Record<CreationKind, string> = {
  workflow:
    "The user's workflow request has no preview yet. Continue it now without another question: fill missing non-secret inputs with stated defaults (a public source that needs no key, input parameters with defaults), build the draft with author_workflow, run dry_run_workflow and show its real output with the assumptions. Ask before building only for a missing secret or login; ask for a missing destination on the result.",
  agent:
    "The user's agent request has no trial yet. Continue it now without another question: fill missing non-secret inputs with stated defaults, check AI access with ai_connection_status, build and preview the workflows the agent needs with author_workflow and dry_run_workflow, store the agent with goal, done-when, workflows and schedule through save_task, and show the real trial output with the assumptions. Ask before building only for a missing secret or login; ask for a missing destination on the result.",
  connector:
    "The user's connector request has no probe yet. Continue it now without another question: fill missing non-secret settings with stated defaults, prepare the connector draft and run probe_connector_draft, then show the real response. Ask only for a missing secret or login.",
};

function isTrial(kind: CreationKind, tool: string): boolean {
  return TRIAL_TOOLS[kind].has(tool) || (kind === "agent" && tool.startsWith("wf_"));
}

export function creationDelivered(kind: CreationKind, tools: ReadonlyArray<string>): boolean {
  if (tools.some((tool) => tool === "cannot_help" || isQuestionTool(tool))) return true;
  const save = SAVE_TOOLS[kind];
  const trial = tools.some((tool) => isTrial(kind, tool));
  return save === null ? trial : trial && tools.includes(save);
}
