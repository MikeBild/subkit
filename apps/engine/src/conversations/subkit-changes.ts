import { findSecretSpans, isLogSensitiveKey, SENSITIVE_KEY_PATTERN } from "../logging/index.ts";
import { DANGEROUS_TOOLS_SET } from "./dangerous-tools.ts";

export type SubkitChangeClass = "reversible" | "always_asks" | "not_covered";

export const SUBKIT_CHANGE_CLASSES: Readonly<Record<string, SubkitChangeClass>> = {
  save_task: "reversible",
  update_workflow: "reversible",
  restore_workflow_version: "reversible",
  create_schedule: "reversible",
  update_schedule: "reversible",
  create_knowledge_source: "reversible",
  update_knowledge_source: "reversible",
  analyze_knowledge_source: "reversible",
  create_skill_draft: "reversible",
  update_skill: "reversible",
  revise_skill: "reversible",
  import_connector_from_spec: "reversible",
  save_connector_draft: "reversible",
  update_tenant_branding: "reversible",
  create_intake_proposal: "reversible",
  revise_intake_proposal: "reversible",
  move_intake_item: "reversible",
  restore_intake_item: "reversible",
  set_default_intake_category: "reversible",
  resolve_capability_gap: "reversible",

  delete_workflow: "always_asks",
  delete_connector: "always_asks",
  delete_knowledge_source: "always_asks",
  delete_subscription: "always_asks",
  delete_schedule: "always_asks",
  delete_skill: "always_asks",
  revoke_api_key: "always_asks",
  revoke_portal_token: "always_asks",
  approve_patch_candidate: "always_asks",
  approve_skill_candidate: "always_asks",
  reject_skill_candidate: "always_asks",
  approve_discovery_artifact: "always_asks",
  publish_skill: "always_asks",
  apply_package_import: "always_asks",
  discard_intake_items: "always_asks",
  abort_task_run: "always_asks",
  reset_tenant_branding: "always_asks",
  create_api_key: "always_asks",
  authenticate_oauth: "always_asks",
  enroll_service_package_connector: "always_asks",
  update_connector: "always_asks",
  promote_connector: "always_asks",
  update_subscription: "always_asks",
  edit_role: "always_asks",
  subkit_update_setting: "always_asks",

  run_workflow: "not_covered",
  run_task: "not_covered",
  rerun_execution: "not_covered",
  export_diagnostic_context: "not_covered",
  export_tenant_package: "not_covered",
  load_skill: "not_covered",
  save_learning: "not_covered",
  propose_workflow_repair: "not_covered",
};

export function isReversibleSubkitChange(tool: string): boolean {
  return (
    SUBKIT_CHANGE_CLASSES[tool] === "reversible" &&
    !DANGEROUS_TOOLS_SET.has(tool) &&
    !tool.startsWith("mcp_")
  );
}

export function changeAlwaysAsks(tool: string, via: string = "mcp"): boolean {
  return (
    DANGEROUS_TOOLS_SET.has(tool) ||
    (via === "mcp" && SUBKIT_CHANGE_CLASSES[tool] === "always_asks")
  );
}

const SCAN_DEPTH = 12;

function credentialIn(value: unknown, depth: number): boolean {
  if (typeof value === "string") return findSecretSpans(value).length > 0;
  if (value === null || typeof value !== "object") return false;
  if (depth > SCAN_DEPTH) return true;
  if (Array.isArray(value)) return value.some((item) => credentialIn(item, depth + 1));
  return Object.entries(value).some(
    ([key, item]) =>
      ((isLogSensitiveKey(key) || SENSITIVE_KEY_PATTERN.test(key)) &&
        typeof item === "string" &&
        item.trim().length > 0) ||
      credentialIn(item, depth + 1),
  );
}

export function carriesCredential(args: Record<string, unknown>): boolean {
  return credentialIn(args, 0);
}
