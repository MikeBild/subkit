import { describe, expect, it } from "bun:test";
import { TOOL_ABSENCE_SAMPLES_DE } from "@shared/i18n/tool-absence-phrases.ts";
import { runCritic, summarizeToolResult } from "../index.ts";

describe("save_workflow_draft rubric", () => {
  it("passes when all structural checks succeed", async () => {
    const v = await runCritic({
      artifact: {
        kind: "save_workflow_draft",
        payload: {
          resource_kind: "workflow",
          resource_id: "wf_123",
          connector_auth_mode: null,
          workflow_trigger_kind: "webhook",
          validated_step_count: 1,
          committed_text: "Workflow committed with auth flow + step 1.",
          referenced_credentials: ["cred_a"],
        },
      },
      snapshot: "tenant has cred_a available",
    });
    expect(v.verdict).toBe("pass");
    expect(v.confidence).toBe(1);
    expect(v.checks?.no_placeholder_markers).toBe(true);
    expect(v.checks?.credentials_exist).toBe(true);
  });

  it("fails on placeholder marker leakage", async () => {
    const v = await runCritic({
      artifact: {
        kind: "save_workflow_draft",
        payload: {
          resource_kind: "connector",
          resource_id: "conn_x",
          connector_auth_mode: "bearer",
          workflow_trigger_kind: null,
          validated_step_count: 1,
          committed_text: "Connector saved at https://[guard:placeholder]/v1.",
          referenced_credentials: [],
        },
      },
    });
    expect(v.verdict).toBe("fail");
    expect(v.confidence).toBeLessThan(1);
    expect(v.reason).toContain("no_placeholder_markers");
    expect(v.hint).toContain("[guard:placeholder]");
  });

  it("fails when a referenced credential is not in the snapshot", async () => {
    const v = await runCritic({
      artifact: {
        kind: "save_workflow_draft",
        payload: {
          resource_kind: "connector",
          resource_id: "conn_y",
          connector_auth_mode: "bearer",
          workflow_trigger_kind: null,
          validated_step_count: 1,
          committed_text: "saved",
          referenced_credentials: ["cred_missing"],
        },
      },
      snapshot: "tenant has cred_a, cred_b",
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.credentials_exist).toBe(false);
  });

  it("fails when resource_id is null (not actually saved)", async () => {
    const v = await runCritic({
      artifact: {
        kind: "save_workflow_draft",
        payload: {
          resource_kind: "workflow",
          resource_id: null,
          connector_auth_mode: null,
          workflow_trigger_kind: "webhook",
          validated_step_count: 1,
          committed_text: "I will save the workflow now.",
          referenced_credentials: [],
        },
      },
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.saved).toBe(false);
  });

  it("fails connector commit when auth mode is missing", async () => {
    const v = await runCritic({
      artifact: {
        kind: "save_workflow_draft",
        payload: {
          resource_kind: "connector",
          resource_id: "conn_z",
          connector_auth_mode: null,
          workflow_trigger_kind: null,
          validated_step_count: 1,
          committed_text: "saved",
          referenced_credentials: [],
        },
      },
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.auth_or_trigger_defined).toBe(false);
  });

  it("fails workflow commit when trigger_kind is 'unknown'", async () => {
    const v = await runCritic({
      artifact: {
        kind: "save_workflow_draft",
        payload: {
          resource_kind: "workflow",
          resource_id: "wf_q",
          connector_auth_mode: null,
          workflow_trigger_kind: "unknown",
          validated_step_count: 1,
          committed_text: "saved",
          referenced_credentials: [],
        },
      },
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.auth_or_trigger_defined).toBe(false);
  });

  it("fails when zero validated steps were recorded", async () => {
    const v = await runCritic({
      artifact: {
        kind: "save_workflow_draft",
        payload: {
          resource_kind: "workflow",
          resource_id: "wf_q",
          connector_auth_mode: null,
          workflow_trigger_kind: "webhook",
          validated_step_count: 0,
          committed_text: "saved",
          referenced_credentials: [],
        },
      },
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.validated_step_present).toBe(false);
  });
});

describe("chat rubric", () => {
  it("passes on grounded text", async () => {
    const v = await runCritic({
      artifact: {
        kind: "chat",
        payload: "Workflow 26828206-0391-4618-bf08-43b500fcae09 is ready to run.",
      },
      snapshot: "26828206-0391-4618-bf08-43b500fcae09, 11111111-2222-3333-4444-555555555555",
    });
    expect(v.verdict).toBe("pass");
  });

  it("fails when an id is not in the snapshot", async () => {
    const v = await runCritic({
      artifact: {
        kind: "chat",
        payload: "I saved 99999999-9999-9999-9999-999999999999 for you.",
      },
      snapshot: "26828206-0391-4618-bf08-43b500fcae09",
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.ids_grounded).toBe(false);
    expect(v.hint).toContain("99999999");
  });

  it("does not flag prose without UUIDs", async () => {
    const v = await runCritic({
      artifact: {
        kind: "chat",
        payload: "I created the connector_stripe template for you.",
      },
      snapshot: "no uuids here",
    });
    expect(v.verdict).toBe("pass");
  });

  it("fails on placeholder leakage", async () => {
    const v = await runCritic({
      artifact: {
        kind: "chat",
        payload: "Open [guard:placeholder] in your browser.",
      },
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.no_placeholder_markers).toBe(false);
  });

  it("fails on stale 'your-tenant' wording when runtime context is set", async () => {
    const v = await runCritic({
      artifact: { kind: "chat", payload: "Open your-tenant.example.com." },
      runtimeContext: { tenant_slug: "acme" },
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.runtime_values_consistent).toBe(false);
  });

  it("fails on a self-contradictory count (5 ≠ 2+2) — live-session final tally", async () => {
    const v = await runCritic({
      artifact: {
        kind: "chat",
        payload: "Fertig. Alle 5 Acme-Ferries-Ressourcen gelöscht: 2 Workflows + 2 Connectors.",
      },
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.counts_consistent).toBe(false);
    expect(v.hint).toContain("counts");
  });

  it("fails when a stated count over-claims its listed items (3 Workflows over 2)", async () => {
    const v = await runCritic({
      artifact: {
        kind: "chat",
        payload: "Das sind 3 Workflows:\n• alpha\n• beta\n• (keine weiteren im Namen)",
      },
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.counts_consistent).toBe(false);
  });

  it("passes a consistent count breakdown", async () => {
    const v = await runCritic({
      artifact: {
        kind: "chat",
        payload: "Deleted 4 resources (2 workflows + 2 connectors).",
      },
    });
    expect(v.verdict).toBe("pass");
    expect(v.checks?.counts_consistent).toBe(true);
  });
});

describe("confidence scaling", () => {
  it("decreases confidence proportionally to number of failed checks", async () => {
    const oneFail = await runCritic({
      artifact: {
        kind: "save_workflow_draft",
        payload: {
          resource_kind: "workflow",
          resource_id: "wf_1",
          connector_auth_mode: null,
          workflow_trigger_kind: "webhook",
          validated_step_count: 1,
          committed_text: "saved [guard:placeholder]",
          referenced_credentials: [],
        },
      },
    });
    const twoFail = await runCritic({
      artifact: {
        kind: "save_workflow_draft",
        payload: {
          resource_kind: "workflow",
          resource_id: null,
          connector_auth_mode: null,
          workflow_trigger_kind: "webhook",
          validated_step_count: 1,
          committed_text: "saved [guard:placeholder]",
          referenced_credentials: [],
        },
      },
    });
    expect(twoFail.confidence).toBeLessThan(oneFail.confidence);
  });
});

describe("chat rubric — permitted next action", () => {
  const refusal = summarizeToolResult("run_workflow", {
    ok: false,
    data: {
      error_code: "workflow_activation_required",
      next_best_actions: ["dry_run_workflow"],
    },
  });
  const available = ["dry_run_workflow", "inspect_workflow_draft", "ask_user_choice"];

  it("fails a reply that stops on a refusal whose permitted remedy was not taken", async () => {
    const v = await runCritic({
      artifact: { kind: "chat", payload: "Konflikte müssen behoben werden." },
      toolResults: [refusal],
      availableTools: available,
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.permitted_next_action_taken).toBe(false);
    expect(v.hint).toContain("dry_run_workflow");
  });

  it("passes once the remedy, a question or the review card follows", async () => {
    for (const later of [
      summarizeToolResult("dry_run_workflow", { ok: true, data: { status: "succeeded" } }),
      summarizeToolResult("ask_user_choice", { ok: true, data: {} }),
      summarizeToolResult("review_workflow_automation", { ok: true, data: {} }),
    ]) {
      const v = await runCritic({
        artifact: { kind: "chat", payload: "Vorschau mit gehaltenen Schreibvorgängen geprüft." },
        toolResults: [refusal, later],
        availableTools: available,
      });
      expect(v.checks?.permitted_next_action_taken).toBe(true);
    }
  });

  it("skips the check without the available tools", async () => {
    const v = await runCritic({
      artifact: { kind: "chat", payload: "Konflikte müssen behoben werden." },
      toolResults: [refusal],
    });
    expect(v.checks?.permitted_next_action_taken).toBeUndefined();
  });

  it("skips the check when the remedy is not available", async () => {
    const v = await runCritic({
      artifact: { kind: "chat", payload: "Konflikte müssen behoben werden." },
      toolResults: [refusal],
      availableTools: ["inspect_workflow_draft"],
    });
    expect(v.checks?.permitted_next_action_taken).toBe(true);
  });

  it("passes a reply that asks for the confirmation a refused write requires", async () => {
    const v = await runCritic({
      artifact: { kind: "chat", payload: "Bitte bestätige das Speichern ausdrücklich." },
      toolResults: [
        summarizeToolResult("save_workflow_draft", {
          ok: false,
          error_code: "destructive_skill_confirmation_required",
          next_best_actions: ["save_workflow_draft"],
        }),
      ],
      availableTools: ["save_workflow_draft", "save_connector_draft"],
    });
    expect(v.checks?.permitted_next_action_taken).toBe(true);
  });

  it("does not require a write remedy", async () => {
    const v = await runCritic({
      artifact: { kind: "chat", payload: "Die Zugangsdaten fehlen noch." },
      toolResults: [
        summarizeToolResult("call_connector", {
          ok: false,
          data: { error_code: "missing_auth", next_best_actions: ["save_connector_draft"] },
        }),
      ],
      availableTools: ["save_connector_draft"],
    });
    expect(v.checks?.permitted_next_action_taken).toBe(true);
  });

  it("requires a read-only remedy the caller marks as read-only", async () => {
    const v = await runCritic({
      artifact: { kind: "chat", payload: "Konflikte müssen behoben werden." },
      toolResults: [
        summarizeToolResult("run_workflow", {
          ok: false,
          data: { error_code: "x", next_best_actions: ["inspect_workflow"] },
        }),
      ],
      availableTools: ["inspect_workflow"],
      readOnlyTools: ["inspect_workflow"],
    });
    expect(v.checks?.permitted_next_action_taken).toBe(false);
  });
});

describe("chat rubric — a creation request delivers its trial", () => {
  const ending = "Open-Meteo ist als Datenquelle festgelegt.";

  it("fails a workflow request turn that ends without a preview or a question", async () => {
    const v = await runCritic({
      artifact: { kind: "chat", payload: ending },
      toolResults: [summarizeToolResult("search_knowledge", { ok: true, data: { hits: [] } })],
      creationRequest: "workflow",
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.creation_trial_delivered).toBe(false);
    expect(v.hint).toContain("dry_run_workflow");
  });

  it("passes once a preview ran, a question is open or the turn abstained", async () => {
    for (const tool of ["dry_run_workflow", "ask_user_form", "ask_user_choice", "cannot_help"]) {
      const v = await runCritic({
        artifact: { kind: "chat", payload: ending },
        toolResults: [summarizeToolResult(tool, { ok: true, data: {} })],
        creationRequest: "workflow",
      });
      expect(v.checks?.creation_trial_delivered).toBe(true);
    }
  });

  it("requires both a trial and the stored agent for an agent request", async () => {
    const preview = summarizeToolResult("dry_run_workflow", { ok: true, data: {} });
    const saved = summarizeToolResult("save_task", { ok: true, data: {} });
    const only = await runCritic({
      artifact: { kind: "chat", payload: ending },
      toolResults: [preview],
      creationRequest: "agent",
    });
    expect(only.checks?.creation_trial_delivered).toBe(false);
    const both = await runCritic({
      artifact: { kind: "chat", payload: ending },
      toolResults: [preview, saved],
      creationRequest: "agent",
    });
    expect(both.checks?.creation_trial_delivered).toBe(true);
  });

  it("skips the check outside a creation request", async () => {
    const v = await runCritic({ artifact: { kind: "chat", payload: ending }, toolResults: [] });
    expect(v.checks?.creation_trial_delivered).toBeUndefined();
  });
});

describe("chat rubric schema", () => {
  it("keeps every check the chat critic reports", async () => {
    const { chatRubric } = await import("../index.ts");
    const checks = {
      ids_grounded: true,
      runtime_values_consistent: true,
      no_placeholder_markers: true,
      counts_consistent: true,
      tool_counts_match: false,
      no_success_after_failure: true,
      processed_ids_in_results: true,
      permitted_next_action_taken: false,
      creation_trial_delivered: false,
    };
    const parsed = chatRubric.schema.parse({
      verdict: "fail",
      confidence: 0.4,
      reason: "x",
      checks,
    });
    expect(parsed.checks).toEqual(checks);
  });
});

describe("critic — false claims that a capability is unavailable", () => {
  const claim = TOOL_ABSENCE_SAMPLES_DE.connectorFunctionMissing;

  it("fails a reply that denies a capability whose tool is in the turn's palette", async () => {
    const v = await runCritic({
      artifact: { kind: "chat", payload: claim },
      toolResults: [],
      availableTools: ["start_connector_from_description", "probe_connector_draft"],
    });
    expect(v.verdict).toBe("fail");
    expect(v.checks?.no_false_tool_absence).toBe(false);
    expect(v.hint).toContain("start_connector_from_description");
  });

  it("passes the same reply when the palette really lacks the capability", async () => {
    const v = await runCritic({
      artifact: { kind: "chat", payload: claim },
      toolResults: [],
      availableTools: ["list_workflows"],
    });
    expect(v.checks?.no_false_tool_absence).toBe(true);
  });
});
