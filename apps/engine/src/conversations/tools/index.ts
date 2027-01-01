import type { z } from "@hono/zod-openapi";
import type { UntrustedSource } from "@shared/untrusted-content.ts";
import type { Executor } from "../../db/client.ts";
import type { EngineClient } from "../../engine-client/index.ts";
import { PERSONAL_NOTES_TOOLS } from "../../personal-notes/index.ts";
import type { ToolCategory } from "../../tools/types.ts";
import { proposeApprovalRuleTool } from "../approval-rules/spoken-rule-tool.ts";
import type { ElicitationBridge } from "../elicitation-bridge.ts";
import type { DraftDocument } from "../types.ts";
import { analyzeScrapeTargetTool } from "./analyze-scrape-target.ts";
import { askUserChoiceTool } from "./ask-user/choice.ts";
import { askUserConfirmTool } from "./ask-user/confirm.ts";
import { askUserFormTool } from "./ask-user/form.ts";
import { askUserMultiTool } from "./ask-user/multi.ts";
import { askUserTextTool } from "./ask-user/text.ts";
import { authenticateOAuthTool } from "./authenticate-oauth.ts";
import { authorWorkflowTool } from "./author-workflow.ts";
import { callConnectorTool } from "./call-connector.ts";
import { isRetryableRead, type ReadRetryDriver } from "./call-connector-read-retry.ts";
import { cannotHelpTool } from "./cannot-help.ts";
import { diagnoseLatestExecutionTool } from "./diagnose-latest-execution.ts";
import { discoverConnectorEndpointsTool } from "./discover-connector-endpoints.ts";
import { discoverSystemsFromFilesTool } from "./discover-systems-from-files.ts";
import { downloadFileTool } from "./download-file.ts";
import { dryRunStepTool } from "./dry-run-step.ts";
import { dryRunTransformTool } from "./dry-run-transform.ts";
import { dryRunWorkflowTool } from "./dry-run-workflow.ts";
import { editRoleTool } from "./edit-role.ts";
import { editWorkflowPatchTool } from "./edit-workflow-patch.ts";
import { enrollServicePackageConnectorTool } from "./enroll-service-package-connector.ts";
import { exportDiagnosticContextTool } from "./export-diagnostic-context.ts";
import { fetchConnectorDocsTool } from "./fetch-connector-docs.ts";
import { fetchConnectorSelfDescriptionTool } from "./fetch-connector-self-description.ts";
import { findConnectorTool } from "./find-connector.ts";
import { findRoleTool } from "./find-role.ts";
import { findSkillTool } from "./find-skill.ts";
import { findUserTool } from "./find-user.ts";
import { findWorkflowTool } from "./find-workflow.ts";
import { importConnectorFromSpecTool } from "./import-connector-from-spec.ts";
import { inspectAuthoringContextTool } from "./inspect-authoring-context.ts";
import { inspectConnectorDraftTool } from "./inspect-connector-draft.ts";
import { inspectRecipeTool } from "./inspect-recipe.ts";
import { inspectRoleTool } from "./inspect-role.ts";
import { inspectWorkflowTool } from "./inspect-workflow.ts";
import { inspectWorkflowDraftTool } from "./inspect-workflow-draft.ts";
import { listAttachmentsTool } from "./list-attachments.ts";
import { listCapabilityGapsTool } from "./list-capability-gaps.ts";
import { listSkillSuggestionsTool } from "./list-skill-suggestions.ts";
import { listSkillsTool } from "./list-skills.ts";
import { manageServicePackageSkillTool } from "./manage-service-package-skill.ts";
import { manageServicePackageWorkflowTool } from "./manage-service-package-workflow.ts";
import { matchConnectorTemplateByUrlTool } from "./match-connector-template-by-url.ts";
import { openWorkflowDraftTool } from "./open-workflow-draft.ts";
import {
  applyPackageImportTool,
  exportTenantPackageTool,
  previewPackageImportTool,
} from "./package-portability.ts";
import { inspectPlaybookTool, updatePlaybookTool } from "./playbook.ts";
import { prepareServicePackageWorkflowTool } from "./prepare-service-package-workflow.ts";
import { previewAttachmentTool } from "./preview-attachment.ts";
import { probeConnectorTool } from "./probe-connector.ts";
import { probeConnectorDraftTool } from "./probe-connector-draft.ts";
import { proposeSchemaMigrationTool } from "./propose-schema-migration.ts";
import { readFileTool } from "./read-file.ts";
import { reportProblemTool } from "./report-problem.ts";
import { requestConnectorReauthTool } from "./request-connector-reauth.ts";
import { reviewWorkflowAutomationTool } from "./review-workflow-automation.ts";
import { saveConnectorDraftTool } from "./save-connector-draft.ts";
import { saveLearningTool } from "./save-learning.ts";
import { saveWorkflowDraftTool } from "./save-workflow-draft.ts";
import { scheduleTaskCheckTool } from "./schedule-task-check.ts";
import { searchDocsTool } from "./search-docs.ts";
import { startConnectorFromDescriptionTool } from "./start-connector-from-description.ts";
import { startConnectorFromTemplateTool } from "./start-connector-from-template.ts";
import { startWorkflowFromRecipeTool } from "./start-workflow-from-recipe.ts";
import { suggestConnectorTemplatesTool } from "./suggest-connector-templates.ts";
import { suggestJsonataPathsTool } from "./suggest-jsonata-paths.ts";
import { switchAuthoringFocusTool } from "./switch-authoring-focus.ts";
import { testConnectorTool } from "./test-connector.ts";
import { updateConnectorDraftTool } from "./update-connector-draft.ts";
import { validateConnectorDraftTool } from "./validate-connector-draft.ts";
import { validateDraftTool } from "./validate-draft.ts";

export interface ToolContext {
  external_receipt?: import("../../identity/index.ts").ExternalReceipt;
  locale?: "de" | "en";
  playbook_mode?: "off" | "auto";
  direct_connector_approval?: import("../../tools/direct-connector-binding.ts").DirectConnectorApproval;
  db: Executor;
  tenant_id: string;
  conversation_id: string;
  actor_id: string | null;
  principal?: import("../../auth/types.ts").ResolvedPrincipal | null;
  task_run?: import("../types.ts").TaskRunMarker | null;
  tool_call_id?: string;
  held_tool_call_id?: string;
  assistant_message_id?: string | null;
  connector_id: string | null;
  workflow_id: string | null;
  engineClient: EngineClient;
  getDraft: () => DraftDocument;
  setDraft: (next: DraftDocument) => Promise<void>;
  abortSignal?: AbortSignal;
  availableToolNames?: ReadonlySet<string>;
  stepToolNames?: ReadonlySet<string>;
  onLog?: (level: "debug" | "info" | "warn" | "error", message: string) => void;
  ask_before_writing?: boolean;
  surface?: "sk_headless" | "sk_interactive" | "mcp" | "web" | "chat";
  mcp_client_name?: string;
  direct_mcp_invocation?: boolean;
  raw_result_scope_id?: string;
  recentUserMessage?: string | null;
  emitDiff?: (params: {
    title: string;
    language: "json" | "yaml" | "text";
    before: string;
    after: string;
  }) => void;
  emitSecretOnce?: (secret: { label: string; value: string }) => void;
  elicitationBridge?: ElicitationBridge;
}

export interface ToolResultPause {
  tool_name:
    | "ask_user_choice"
    | "ask_user_multi"
    | "ask_user_text"
    | "ask_user_form"
    | "ask_user_confirm";
  kind?: "save_workflow_draft" | "external_write" | "authorization" | "generic";
  summary: string;
  elicitation_id: string;
  input?: unknown;
  diff?: unknown;
  target?: unknown;
}

export type ToolResult =
  | {
      ok: true;
      data: unknown;
      pause?: ToolResultPause;
      committed_workflow_id?: string;
    }
  | {
      ok: false;
      data?: unknown;
      error_code?: string;
      message?: string;
      details?: unknown;
      next_best_actions?: string[];
      pause?: ToolResultPause;
      committed_workflow_id?: string;
    };

export interface ToolEffect {
  connector: string;
  method: string;
  target: string | null;
}

export type ToolPrecheck = { ok: false; result: ToolResult } | { ok: true; effect?: ToolEffect };

export interface ConversationTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: z.ZodTypeAny;
  readonly category: ToolCategory;
  readonly authoring_resource?: "connector" | "workflow";
  execute(ctx: ToolContext, args: unknown): Promise<ToolResult>;
  precheck?(ctx: ToolContext, args: unknown): Promise<ToolPrecheck>;
  readonly use_case?: string;
  readonly important_notes?: readonly string[];
  readonly requires_skill?: string;
  readonly visible_when_readonly?: boolean;
  readonly chat_only?: boolean;
  readonly inert_proposal?: boolean;
  readonly captures_draft_snapshot?: boolean;
  readonly authoring_only?: boolean;
  readonly accepts_attachment_file_id?: boolean;
  readonly example_input?: Readonly<Record<string, unknown>>;
  readonly strict?: boolean;
  readonly requires_persisted_workflow?: boolean;
  readonly requires_draft?: boolean;
  readonly external_output?: UntrustedSource;
  readonly permission?: {
    readonly action: string;
    readonly resourceType: string;
    readonly resourceIdArg?: string;
    readonly resolveResourceId?: (
      ctx: ToolContext,
      rawArgs: Record<string, unknown>,
    ) => Promise<string | null>;
    readonly denied_code?: string;
    readonly denyResult?: (permission: string, reason: string) => ToolResult;
  };
}

const registry: Map<string, ConversationTool> = new Map();

import { sealSchema } from "./seal-schema.ts";

function register(tool: ConversationTool): void {
  const sealed: ConversationTool = {
    ...tool,
    inputSchema: sealSchema(tool.inputSchema),
  };
  registry.set(sealed.name, sealed);
}

register(inspectPlaybookTool);
register(updatePlaybookTool);
register(listSkillsTool);
register(fetchConnectorDocsTool);
register(fetchConnectorSelfDescriptionTool);
register(enrollServicePackageConnectorTool);
register(prepareServicePackageWorkflowTool);
register(manageServicePackageSkillTool);
register(manageServicePackageWorkflowTool);
register(inspectAuthoringContextTool);
register(exportDiagnosticContextTool);
register(exportTenantPackageTool);
register(previewPackageImportTool);
register(applyPackageImportTool);
register(inspectConnectorDraftTool);
register(inspectWorkflowDraftTool);
register(inspectWorkflowTool);
register(saveLearningTool);
register(proposeApprovalRuleTool);
register(searchDocsTool);
register(analyzeScrapeTargetTool);
register(listSkillSuggestionsTool);
register(listCapabilityGapsTool);
register(switchAuthoringFocusTool);
register(listAttachmentsTool);
register(previewAttachmentTool);
register(readFileTool);
register(downloadFileTool);
register(probeConnectorTool);
register(probeConnectorDraftTool);
register(testConnectorTool);
register(callConnectorTool);
register(authorWorkflowTool);
register(saveConnectorDraftTool);
register(authenticateOAuthTool);
register(startConnectorFromDescriptionTool);
register(startConnectorFromTemplateTool);
register(startWorkflowFromRecipeTool);
register(inspectRecipeTool);
register(suggestConnectorTemplatesTool);
register(suggestJsonataPathsTool);
register(findWorkflowTool);
register(findConnectorTool);
register(requestConnectorReauthTool);
register(reviewWorkflowAutomationTool);
register(findSkillTool);
register(findRoleTool);
register(findUserTool);
register(inspectRoleTool);
register(editRoleTool);
register(matchConnectorTemplateByUrlTool);
register(importConnectorFromSpecTool);
register(editWorkflowPatchTool);
register(openWorkflowDraftTool);
register(proposeSchemaMigrationTool);
register(updateConnectorDraftTool);
register(diagnoseLatestExecutionTool);
register(discoverConnectorEndpointsTool);
register(discoverSystemsFromFilesTool);
register(dryRunStepTool);
register(dryRunTransformTool);
register(dryRunWorkflowTool);
register(validateDraftTool);
register(validateConnectorDraftTool);
register(saveWorkflowDraftTool);
register(askUserChoiceTool);
register(askUserMultiTool);
register(askUserTextTool);
register(askUserFormTool);
register(askUserConfirmTool);
register(cannotHelpTool);
register(reportProblemTool);
register(scheduleTaskCheckTool);

import { loadSkillTool } from "./load-skill.ts";

register(loadSkillTool);

import { getRawResultTool } from "./get-raw-result.ts";

register(getRawResultTool);

import { inspectExecutionStepTool } from "./inspect-execution-step.ts";

register(inspectExecutionStepTool);

import { inspectExecutionTool } from "./inspect-execution.ts";

register(inspectExecutionTool);

import { testRbacExpressionTool } from "./test-rbac-expression.ts";

register(testRbacExpressionTool);

import { getVendorRecipeTool } from "./get-vendor-recipe.ts";

register(getVendorRecipeTool);

import { listDraftSnapshotsTool } from "./list-draft-snapshots.ts";
import { restoreDraftSnapshotTool } from "./restore-draft-snapshot.ts";
import { restoreWorkflowVersionTool } from "./restore-workflow-version.ts";

register(listDraftSnapshotsTool);
register(restoreDraftSnapshotTool);
register(restoreWorkflowVersionTool);

import { ALL_ENGINE_API_READ_TOOLS } from "./engine-api/index.ts";
import { ALL_ENGINE_API_WRITE_TOOLS } from "./engine-api/writes/index.ts";
import { taskWriteTools } from "./engine-api/writes/tasks.ts";

for (const t of ALL_ENGINE_API_READ_TOOLS) register(t);
for (const t of ALL_ENGINE_API_WRITE_TOOLS) register(t);
for (const t of taskWriteTools) register(t);
for (const t of PERSONAL_NOTES_TOOLS) register(t);

export function getTool(name: string): ConversationTool | undefined {
  return registry.get(name);
}

export function listTools(): ConversationTool[] {
  return [...registry.values()];
}

const READ_DRIVERS: ReadonlySet<string> = new Set(["http", "graphql", "s3"]);

const readsOverHttp = (input: { method?: string }) => isRetryableRead("http", input);

export function toolCallOnlyReads(call: {
  tool: string;
  input: unknown;
  outcome: string | null;
  driver: string | null;
}): boolean {
  if (call.outcome === "denied" || call.outcome === "expired") return true;
  if (call.tool === "call_connector") {
    const input = (call.input ?? {}) as { method?: string; body?: unknown; allow_writes?: unknown };
    if (call.driver === "postgres") return input.allow_writes !== true;
    if (call.driver === null)
      return input.allow_writes !== true && input.method !== undefined && readsOverHttp(input);
    return READ_DRIVERS.has(call.driver) && isRetryableRead(call.driver as ReadRetryDriver, input);
  }
  if (call.tool === "load_skill") return true;
  if (call.tool === "probe_connector")
    return readsOverHttp((call.input ?? {}) as { method?: string });
  const category = getTool(call.tool)?.category;
  return category === "tenant_read" || category === "draft_write";
}

import { diagnoseWorkflowTool, proposeWorkflowRepairTool } from "./gate-repair.ts";

register(diagnoseWorkflowTool);
register(proposeWorkflowRepairTool);
