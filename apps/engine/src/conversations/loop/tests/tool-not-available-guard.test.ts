import { describe, expect, it } from "bun:test";
import { detectToolHallucinatedAbsence } from "../tool-not-available-guard.ts";

const PALETTE = new Set([
  "create_schedule",
  "update_schedule",
  "list_schedules",
  "edit_workflow_patch",
  "save_workflow_draft",
]);

describe("detectToolHallucinatedAbsence", () => {
  it("fires when the model claims a palette tool is unavailable (paren-list form)", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText:
        "the tools to create or update schedules (create_schedule, update_schedule) are not available in this conversation interface",
      palette: PALETTE,
    });
    expect(v.hallucinated).toBe(true);
    expect(v.toolName).toBe("create_schedule");
  });

  it("fires when the model says 'X is not part of my toolset'", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText: "list_schedules is not part of my toolset",
      palette: PALETTE,
    });
    expect(v.hallucinated).toBe(true);
    expect(v.toolName).toBe("list_schedules");
  });

  it("fires when the model says 'I don't have access to X'", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText: "I don't have access to edit_workflow_patch in this session",
      palette: PALETTE,
    });
    expect(v.hallucinated).toBe(true);
    expect(v.toolName).toBe("edit_workflow_patch");
  });

  it("stays quiet when the denied tool is genuinely not in the palette", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText: "the send_carrier_pigeon tool is not available",
      palette: PALETTE,
    });
    expect(v.hallucinated).toBe(false);
    expect(v.toolName).toBeNull();
  });

  it("stays quiet on generic 'X is not available yet' phrasing", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText: "the result is not available yet — give it a moment",
      palette: PALETTE,
    });
    expect(v.hallucinated).toBe(false);
  });

  it("stays quiet on legitimate explanatory prose", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText:
        "I called edit_workflow_patch and it returned a draft. The next step is dry_run_workflow.",
      palette: PALETTE,
    });
    expect(v.hallucinated).toBe(false);
  });

  it("stays quiet when palette is empty", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText: "create_schedule is not available",
      palette: new Set(),
    });
    expect(v.hallucinated).toBe(false);
  });

  it("ignores short tokens (under 4 chars) to avoid false matches", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText: "the foo tool is not available",
      palette: new Set(["foo"]),
    });
    expect(v.hallucinated).toBe(false);
  });

  it("returns first match when multiple tools are denied", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText:
        "create_schedule is not part of my toolset and update_schedule is not part of my toolset either",
      palette: PALETTE,
    });
    expect(v.hallucinated).toBe(true);
    expect(v.toolName).toBe("create_schedule");
  });

  it("fires on a German capability claim that names no tool", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText:
        "Ich kann hier nicht weitermachen, weil die Funktion zum Anlegen des Connectors in dieser Unterhaltung gerade nicht verfügbar ist.",
      palette: new Set(["start_connector_from_description", "probe_connector_draft"]),
    });
    expect(v.hallucinated).toBe(true);
    expect(v.toolName).toBe("start_connector_from_description");
    expect(v.capability).toBe("connector creation");
  });

  it("fires on an English capability claim about activation", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText: "Activating the workflow is not available to me in this chat.",
      palette: new Set(["review_workflow_automation"]),
    });
    expect(v.toolName).toBe("review_workflow_automation");
  });

  it("stays quiet when the capability's tools are not in the palette", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText: "Das Anlegen von Connectors steht mir hier nicht zur Verfügung.",
      palette: new Set(["list_workflows"]),
    });
    expect(v.hallucinated).toBe(false);
  });

  it("stays quiet when an upstream service is unavailable", () => {
    const v = detectToolHallucinatedAbsence({
      assistantText:
        "Der Wetterdienst ist gerade nicht verfügbar; der Connector antwortet mit 503.",
      palette: new Set(["start_connector_from_description", "run_workflow"]),
    });
    expect(v.hallucinated).toBe(false);
  });
});
