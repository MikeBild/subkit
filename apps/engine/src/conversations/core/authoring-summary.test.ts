import { describe, expect, it } from "bun:test";
import fc from "fast-check";
import { FROZEN_NOW } from "../../test-helpers/determinism/clock.ts";
import { createEmptyState } from "../authoring-state/normalize.ts";
import { computeReadiness as legacyComputeReadiness } from "../authoring-state/summary.ts";
import type {
  AuthoringSummary,
  ConnectorDraftDocument,
  WorkflowDraftDocument,
  WorkflowDraftPreviewSummary,
} from "../types.ts";
import {
  computeBlockedBy,
  computeConnectorMissingFields,
  computeNextAction,
  computeNextSuggestedTool,
  computeReadiness,
} from "./authoring-summary.ts";

function activeConnector(): AuthoringSummary["active_target"] {
  return {
    kind: "connector",
    name: "Gmail",
    slug: "google-gmail",
    id: null,
    environment: "dev",
    lifecycle_state: "draft_only",
  };
}

function emptyWorkflow(): WorkflowDraftDocument {
  return { name: "", steps: [] };
}

function oauth2DraftValidated(): ConnectorDraftDocument {
  return {
    name: "Gmail",
    slug: "google-gmail",
    driver: "http",
    environment: "dev",
    auth_type: "oauth2",
    base_url: "https://gmail.googleapis.com",
    validation: { ok: true, missing_fields: [], errors: [] },
    config: { oauth: { client_id: "x", client_secret: "y" } },
  };
}

function freshen<
  K extends "connector_inspected" | "connector_validated" | "connector_authenticated",
>(state: ReturnType<typeof createEmptyState>, ...keys: K[]) {
  for (const key of keys) {
    state.checkpoints[key] = {
      key,
      mutation_seq: state.connector_mutation_seq,
      verified_at: new Date(FROZEN_NOW).toISOString(),
      verified_by_tool: "test",
      ok: true,
      summary: null,
    };
  }
  return state;
}

function workflowDraft(
  execution_privacy?: WorkflowDraftDocument["execution_privacy"],
): WorkflowDraftDocument {
  return {
    name: "github-briefing",
    ...(execution_privacy ? { execution_privacy } : {}),
    steps: [{ id: "read", kind: "transform", expression: "return {};", language: "javascript" }],
  };
}

function freshenWorkflow(
  state: ReturnType<typeof createEmptyState>,
  ...keys: Array<"workflow_inspected" | "workflow_validated" | "workflow_previewed">
) {
  for (const key of keys) {
    state.checkpoints[key] = {
      key,
      mutation_seq: state.workflow_mutation_seq,
      verified_at: new Date(FROZEN_NOW).toISOString(),
      verified_by_tool: "test",
      ok: true,
      summary: null,
    };
  }
  return state;
}

function activeWorkflow(): AuthoringSummary["active_target"] {
  return {
    kind: "workflow",
    name: "github-briefing",
    slug: "github-briefing",
    id: null,
    environment: "prod",
    lifecycle_state: "draft_only",
  };
}

describe("computeBlockedBy — OAuth2 lifecycle ordering", () => {
  it("for OAuth2 drafts awaiting authentication, suggests authenticate_oauth and suppresses probe_connector_draft", () => {
    const state = freshen(
      createEmptyState("connector"),
      "connector_inspected",
      "connector_validated",
    );
    const blocked = computeBlockedBy(
      state,
      oauth2DraftValidated(),
      emptyWorkflow(),
      null,
      activeConnector(),
    );
    expect(blocked).toContain("authenticate_oauth");
    expect(blocked).not.toContain("probe_connector_draft");
  });

  it("after OAuth2 authentication, surfaces probe_connector_draft as the next blocker", () => {
    const state = freshen(
      createEmptyState("connector"),
      "connector_inspected",
      "connector_validated",
      "connector_authenticated",
    );
    const blocked = computeBlockedBy(
      state,
      oauth2DraftValidated(),
      emptyWorkflow(),
      null,
      activeConnector(),
    );
    expect(blocked).not.toContain("authenticate_oauth");
    expect(blocked).toContain("probe_connector_draft");
  });

  it("non-OAuth2 drafts surface probe_connector_draft alongside the credential gate (existing behaviour)", () => {
    const state = freshen(
      createEmptyState("connector"),
      "connector_inspected",
      "connector_validated",
    );
    const draft: ConnectorDraftDocument = {
      name: "GitHub",
      slug: "github-api",
      driver: "http",
      environment: "dev",
      auth_type: "bearer",
      base_url: "https://api.github.com",
      validation: { ok: true, missing_fields: [], errors: [] },
    };
    const blocked = computeBlockedBy(state, draft, emptyWorkflow(), null, activeConnector());
    expect(blocked).toContain("ask_user_form");
    expect(blocked).toContain("probe_connector_draft");
  });
});

describe("computeBlockedBy — sensitive workflow persistence", () => {
  it("requires a fresh metadata test run before a sensitive draft can save", () => {
    const state = freshenWorkflow(
      createEmptyState("workflow"),
      "workflow_inspected",
      "workflow_validated",
    );
    const blocked = computeBlockedBy(
      state,
      null,
      workflowDraft("sensitive"),
      null,
      activeWorkflow(),
    );

    expect(blocked).toContain("dry_run_workflow");
  });

  it("lets a sensitive draft save after a green metadata test run", () => {
    const state = freshenWorkflow(
      createEmptyState("workflow"),
      "workflow_inspected",
      "workflow_validated",
      "workflow_previewed",
    );
    const draft = workflowDraft("sensitive");
    const active = activeWorkflow();
    const blocked = computeBlockedBy(
      state,
      null,
      draft,
      { ok: true, summary: "Sensitive test run succeeded", preview: null },
      active,
    );

    expect(blocked).toEqual([]);
    expect(computeReadiness(active, blocked)).toBe("ready_to_save");
    expect(computeNextAction(state, active, blocked, draft)).toContain("metadata-only test run");
  });

  it("keeps inspection and validation freshness gates for sensitive drafts", () => {
    const state = freshenWorkflow(createEmptyState("workflow"), "workflow_inspected");
    const blocked = computeBlockedBy(
      state,
      null,
      workflowDraft("sensitive"),
      null,
      activeWorkflow(),
    );

    expect(blocked).toContain("validate_draft");
    expect(blocked).toContain("dry_run_workflow");
  });

  it("continues to require preview for ordinary workflow drafts", () => {
    const state = freshenWorkflow(
      createEmptyState("workflow"),
      "workflow_inspected",
      "workflow_validated",
    );
    const blocked = computeBlockedBy(state, null, workflowDraft(), null, activeWorkflow());

    expect(blocked).toContain("dry_run_workflow");
  });
});

const workflowId = "00000000-0000-4000-8000-000000000011";
const draftVersionId = "00000000-0000-4000-8000-000000000012";
const activeVersionId = "00000000-0000-4000-8000-000000000013";

function persistedWorkflowState(
  persistence_kind: "draft" | "active",
  options: { previewed?: boolean; executed?: boolean } = {},
) {
  const state = createEmptyState("workflow");
  const verified_at = new Date(FROZEN_NOW).toISOString();
  state.persisted_resources = [
    {
      kind: "workflow",
      id: workflowId,
      slug: "github-briefing",
      name: "github-briefing",
      version_id: persistence_kind === "draft" ? draftVersionId : activeVersionId,
      version: 2,
      environment: null,
      saved_at: verified_at,
      draft_version_id: persistence_kind === "draft" ? draftVersionId : null,
      current_version_id: activeVersionId,
      persistence_kind,
    },
  ];
  state.checkpoints.workflow_persisted = {
    key: "workflow_persisted",
    mutation_seq: state.workflow_mutation_seq,
    verified_at,
    verified_by_tool: "test",
    ok: true,
    summary: null,
  };
  if (options.previewed) {
    state.checkpoints.workflow_previewed = {
      key: "workflow_previewed",
      mutation_seq: state.workflow_mutation_seq,
      verified_at,
      verified_by_tool: "dry_run_workflow",
      ok: true,
      summary: null,
    };
  }
  if (options.executed) {
    state.latest_execution = {
      execution_id: "00000000-0000-4000-8000-000000000014",
      workflow_id: workflowId,
      workflow_version_id: activeVersionId,
      status: "succeeded",
      environment: "prod",
      warnings_count: 0,
      recorded_at: verified_at,
      diagnosis_available: false,
    };
  }
  return state;
}

function persistedTarget(): AuthoringSummary["active_target"] {
  return { ...activeWorkflow(), id: workflowId, lifecycle_state: "persisted" };
}

const greenPreview: WorkflowDraftPreviewSummary = { ok: true, summary: "held", step_traces: [] };

describe("saved inactive workflow drafts", () => {
  it("does not treat a failed fresh preview as a reviewed inactive draft", () => {
    const state = persistedWorkflowState("draft", { previewed: true });
    const blocked = computeBlockedBy(
      state,
      null,
      workflowDraft(),
      { ok: false, summary: "preview failed", step_traces: [] },
      persistedTarget(),
    );
    expect(blocked).toContain("dry_run_workflow");
  });

  it("steers to a held-write preview instead of a run", () => {
    const state = persistedWorkflowState("draft");
    const active = persistedTarget();
    const draft = workflowDraft();
    const blocked = computeBlockedBy(state, null, draft, null, active);

    expect(blocked).toContain("dry_run_workflow");
    expect(computeReadiness(active, blocked)).toBe("ready_to_probe");
    expect(computeNextSuggestedTool(state, active, blocked, draft)).toBe("dry_run_workflow");
    expect(computeNextAction(state, active, blocked, draft)).not.toContain(
      "Run the saved workflow",
    );
  });

  it("hands a previewed inactive draft to human review", () => {
    const state = persistedWorkflowState("draft", { previewed: true });
    const active = persistedTarget();
    const draft = workflowDraft();
    const blocked = computeBlockedBy(state, null, draft, greenPreview, active);

    expect(blocked).not.toContain("dry_run_workflow");
    expect(computeReadiness(active, blocked)).toBe("saved");
    expect(computeNextSuggestedTool(state, active, blocked, draft)).toBe(
      "review_workflow_automation",
    );
    expect(computeNextAction(state, active, blocked, draft)).toContain("human");
  });

  it("never suggests a run for an inactive draft after an earlier execution", () => {
    const state = persistedWorkflowState("draft", { previewed: true, executed: true });
    const active = persistedTarget();
    const draft = workflowDraft();
    const blocked = computeBlockedBy(state, null, draft, greenPreview, active);

    expect(computeNextSuggestedTool(state, active, blocked, draft)).not.toBe("run_workflow");
    expect(computeNextAction(state, active, blocked, draft)).not.toContain("Run the saved");
  });

  it("keeps verifying an active saved workflow by running it", () => {
    const state = persistedWorkflowState("active");
    const active = persistedTarget();
    const draft = workflowDraft();
    const blocked = computeBlockedBy(state, null, draft, null, active);

    expect(blocked).toEqual([]);
    expect(computeReadiness(active, blocked)).toBe("saved");
    expect(computeNextSuggestedTool(state, active, blocked, draft)).toBe("run_workflow");
  });
});

describe("authoring summary core boundary", () => {
  it("keeps the former authoring-state entrypoint as the identical public function", () => {
    expect(legacyComputeReadiness).toBe(computeReadiness);
  });

  it("does not mutate connector drafts while deriving missing fields", () => {
    const option = { seed: 20261109, numRuns: 100 } as const;
    fc.assert(
      fc.property(
        fc.tuple(fc.string({ maxLength: 20 }), fc.string({ maxLength: 40 })).map(
          ([name, base_url]): ConnectorDraftDocument => ({
            name,
            driver: "http",
            environment: "dev",
            auth_type: "none",
            base_url,
            validation: { ok: true, missing_fields: [], errors: [] },
          }),
        ),
        (draft) => {
          const before = JSON.stringify(draft);
          computeConnectorMissingFields(draft);
          if (JSON.stringify(draft) !== before)
            throw new Error("computeConnectorMissingFields mutated input");
        },
      ),
      option,
    );
  });
});

it("bug #1058: MCP OAuth has no HTTP OAuth or credential blocker before saving", () => {
  const state = freshen(
    createEmptyState("connector"),
    "connector_inspected",
    "connector_validated",
  );
  const connector = {
    ...oauth2DraftValidated(),
    driver: "mcp" as const,
    config: { mcp: { auth: { kind: "oauth2" } } },
  };
  const blocked = computeBlockedBy(state, connector, emptyWorkflow(), null, activeConnector());
  expect(blocked).not.toContain("authenticate_oauth");
  expect(blocked).not.toContain("ask_user_form");
  expect(blocked).not.toContain("probe_connector_draft");
});
