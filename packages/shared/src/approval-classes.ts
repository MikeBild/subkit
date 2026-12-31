export const SWITCHABLE_APPROVAL_CLASSES = [
  "subkit_changes",
  "sign_in",
  "connector_changes",
  "settings_rights",
  "runs",
  "delete_revoke",
] as const;

export const FIXED_APPROVAL_CLASSES = ["credentials", "device_sensitive"] as const;

export const APPROVAL_PROFILES = ["careful", "standard", "quick"] as const;

export const APPROVAL_CLASSES_ANCHOR = "approval-classes";
export const APPROVAL_CLASSES_SETTING_URL = `/cockpit/settings?area=rules#${APPROVAL_CLASSES_ANCHOR}`;

export type SwitchableApprovalClass = (typeof SWITCHABLE_APPROVAL_CLASSES)[number];
export type FixedApprovalClass = (typeof FIXED_APPROVAL_CLASSES)[number];
export type ApprovalClass = SwitchableApprovalClass | FixedApprovalClass;
export type ApprovalProfile = (typeof APPROVAL_PROFILES)[number];
export type ApprovalClassMode = "ask" | "allow";
export type ApprovalClassModes = Readonly<Record<SwitchableApprovalClass, ApprovalClassMode>>;

export const APPROVAL_CLASS_OF_TOOL: Readonly<Record<string, ApprovalClass>> = {
  save_task: "subkit_changes",
  pause_task: "subkit_changes",
  resume_task: "subkit_changes",
  update_workflow: "subkit_changes",
  restore_workflow_version: "subkit_changes",
  create_schedule: "subkit_changes",
  update_schedule: "subkit_changes",
  create_knowledge_source: "subkit_changes",
  update_knowledge_source: "subkit_changes",
  analyze_knowledge_source: "subkit_changes",
  create_skill_draft: "subkit_changes",
  update_skill: "subkit_changes",
  revise_skill: "subkit_changes",
  import_connector_from_spec: "subkit_changes",
  save_connector_draft: "subkit_changes",
  update_tenant_branding: "subkit_changes",
  create_intake_proposal: "subkit_changes",
  revise_intake_proposal: "subkit_changes",
  move_intake_item: "subkit_changes",
  restore_intake_item: "subkit_changes",
  set_default_intake_category: "subkit_changes",
  resolve_capability_gap: "subkit_changes",
  manage_service_package_skill: "subkit_changes",
  manage_service_package_workflow: "subkit_changes",

  authenticate_oauth: "sign_in",

  update_connector: "connector_changes",
  promote_connector: "connector_changes",
  enroll_service_package_connector: "connector_changes",

  subkit_update_setting: "settings_rights",
  edit_role: "settings_rights",
  update_subscription: "settings_rights",
  approve_patch_candidate: "settings_rights",
  approve_skill_candidate: "settings_rights",
  reject_skill_candidate: "settings_rights",
  approve_discovery_artifact: "settings_rights",
  publish_skill: "settings_rights",
  apply_package_import: "settings_rights",
  reset_tenant_branding: "settings_rights",

  rerun_execution: "runs",
  abort_execution: "runs",
  abort_task_run: "runs",

  delete_workflow: "delete_revoke",
  delete_connector: "delete_revoke",
  delete_knowledge_source: "delete_revoke",
  delete_subscription: "delete_revoke",
  delete_schedule: "delete_revoke",
  delete_skill: "delete_revoke",
  discard_intake_items: "delete_revoke",
  revoke_api_key: "delete_revoke",
  revoke_portal_token: "delete_revoke",

  create_api_key: "credentials",
};

export const UNGATED_WRITE_TOOLS: ReadonlySet<string> = new Set([
  "run_workflow",
  "run_task",
  "export_diagnostic_context",
  "export_tenant_package",
  "load_skill",
  "save_learning",
  "propose_workflow_repair",
  "propose_approval_rule",
  "remember_for_me",
]);

export const PROFILE_MODES: Readonly<Record<ApprovalProfile, ApprovalClassModes>> = {
  careful: {
    subkit_changes: "ask",
    sign_in: "ask",
    connector_changes: "ask",
    settings_rights: "ask",
    runs: "ask",
    delete_revoke: "ask",
  },
  standard: {
    subkit_changes: "ask",
    sign_in: "allow",
    connector_changes: "ask",
    settings_rights: "ask",
    runs: "ask",
    delete_revoke: "ask",
  },
  quick: {
    subkit_changes: "allow",
    sign_in: "allow",
    connector_changes: "allow",
    settings_rights: "allow",
    runs: "allow",
    delete_revoke: "ask",
  },
};

export const DEFAULT_APPROVAL_PROFILE: ApprovalProfile = "standard";

export function isSwitchableApprovalClass(value: string): value is SwitchableApprovalClass {
  return (SWITCHABLE_APPROVAL_CLASSES as readonly string[]).includes(value);
}

export function approvalClassOf(tool: string): ApprovalClass | null {
  return APPROVAL_CLASS_OF_TOOL[tool] ?? null;
}

export function approvalModes(stored: unknown): ApprovalClassModes {
  const base = PROFILE_MODES[DEFAULT_APPROVAL_PROFILE];
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return base;
  const given = stored as Record<string, unknown>;
  return Object.fromEntries(
    SWITCHABLE_APPROVAL_CLASSES.map((id) => [
      id,
      given[id] === "allow" || given[id] === "ask" ? given[id] : base[id],
    ]),
  ) as unknown as ApprovalClassModes;
}

export function profileModes(
  profile: ApprovalProfile,
  current: ApprovalClassModes,
): ApprovalClassModes {
  const modes = PROFILE_MODES[profile];
  return profile === "quick" ? { ...modes, delete_revoke: current.delete_revoke } : modes;
}

export function profileOf(modes: ApprovalClassModes): ApprovalProfile | "custom" {
  return (
    APPROVAL_PROFILES.find((profile) => {
      const preset = profileModes(profile, modes);
      return SWITCHABLE_APPROVAL_CLASSES.every((id) => preset[id] === modes[id]);
    }) ?? "custom"
  );
}
