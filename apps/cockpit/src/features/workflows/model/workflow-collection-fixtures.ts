import type { WorkflowListItem } from "./workflow-collection";

export const NOW = "2026-12-05T08:00:00.000Z";

export function workflow(patch: Partial<WorkflowListItem> = {}): WorkflowListItem {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    operating_status: "active",
    connector_references: [
      { step_id: "read", connector_id: "c1", slug: "github", name: "GitHub", reason: "available" },
    ],
    creator: null,
    checksum: null,
    tenant_id: "t",
    slug: "issues",
    category: "development",
    category_source: "human",
    name: "Offene Issues",
    description: null,
    description_source: "human",
    lifecycle: "active",
    current_version_id: null,
    draft_version_id: null,
    current_version: 1,
    created_at: "2026-11-01T08:00:00.000Z",
    updated_at: NOW,
    last_executed_at: NOW,
    health_state: "healthy",
    health_reason: null,
    health_changed_at: null,
    invalid: false,
    steps: [
      { id: "read", kind: "request", connector_id: "c1", http: { method: "GET", path: "/issues" } },
    ],
    input_schema: null,
    output_schema: null,
    output_transform: null,
    output_transform_function: null,
    response_filters: null,
    validation_expression: null,
    validation_function: null,
    timeout_ms: null,
    max_llm_tokens_per_run: null,
    trigger: { kind: "request" },
    schedule: null,
    pending_schedule: null,
    webhooks_active: 0,
    effective_trigger: { kind: "webhook", source: "binding", state: "active" },
    connectors: ["github"],
    authority_environments: { dev: null, prod: null },
    ...patch,
  };
}
