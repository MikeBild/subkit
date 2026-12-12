import { describe, expect, test } from "bun:test";
import { type TranslationKey, translate } from "@/lib/i18n";
import { liveTestState, resumeNextAction, resumeStageLabel, resumeSummaryLine } from "./resume";

const de = (key: TranslationKey, values?: Record<string, string | number>) =>
  translate("de", key, values);
const en = (key: TranslationKey, values?: Record<string, string | number>) =>
  translate("en", key, values);
const day = (iso: string) => iso.slice(0, 10);

const STAGES = [
  { stage: "awaiting_approval", kind: "connector", name: "Reporting API" },
  { stage: "connector_drafting", kind: "connector", name: "Reporting API" },
  { stage: "connector_ready_to_save", kind: "connector", name: "Reporting API" },
  { stage: "connector_saved", kind: "none", name: null },
  { stage: "workflow_drafting", kind: "workflow", name: "Monatsreport" },
  { stage: "workflow_ready_to_commit", kind: "workflow", name: "Monatsreport" },
  { stage: "workflow_saved", kind: "workflow", name: "Monatsreport" },
  { stage: "workflow_open", kind: "workflow", name: "Monatsreport" },
  { stage: "onboarding", kind: "none", name: null },
] as const;

function summary(entry: (typeof STAGES)[number]) {
  return resumeSummaryLine(
    {
      stage: entry.stage,
      active_target: { kind: entry.kind, name: entry.name, environment: null },
    },
    de,
    day,
  );
}

describe("cockpit chat resume", () => {
  test("maps only a completed successful run to a successful development test", () => {
    expect(liveTestState("queued")).toBe("pending");
    expect(liveTestState("running")).toBe("running");
    expect(liveTestState("succeeded")).toBe("succeeded");
    expect(liveTestState("failed")).toBe("failed");
    expect(liveTestState("aborted")).toBe("failed");
    expect(liveTestState("timed_out")).toBe("failed");
    expect(liveTestState("held")).toBe("blocked");
  });

  test("a single run whose writes were held never reads as a success", () => {
    expect(liveTestState("succeeded", true)).toBe("held");
    expect(liveTestState("succeeded", false)).toBe("succeeded");
    expect(liveTestState("running", true)).toBe("running");
  });

  test("speaks German in every state the engine can be in", () => {
    for (const entry of STAGES) {
      const line = summary(entry);
      if (entry.stage === "onboarding") {
        expect(line).toBeNull();
        continue;
      }
      expect(line, `${entry.stage} still reads as engine prose`).not.toMatch(
        /^You (were|have|saved)\b/,
      );
      expect(line?.length ?? 0, `${entry.stage} has no line at all`).toBeGreaterThan(0);
    }
  });

  test("gives each stage its own sentence rather than one catch-all", () => {
    const lines = new Set(STAGES.map(summary));
    expect(lines.size).toBe(STAGES.length);
  });

  test("names the target inside the sentence", () => {
    expect(summary(STAGES[1])).toContain("Reporting API");
    expect(summary(STAGES[4])).toContain("Monatsreport");
  });

  test("survives the sentence arriving without its appended next action", () => {
    expect(resumeSummaryLine({ stage: "onboarding", active_target: null }, de, day)).toBeNull();
  });

  test("says nothing for a stage it has not learned, rather than a filler", () => {
    expect(
      resumeSummaryLine({ stage: "some_future_stage", active_target: null }, de, day),
    ).toBeNull();
  });

  test("names an unnamed target without leaking the word none", () => {
    const line = resumeSummaryLine(
      { stage: "connector_drafting", active_target: { kind: "connector", name: "none" } },
      de,
      day,
    );
    expect(line).not.toContain("none");
    expect(line).toContain("Konnektor");
  });

  test("keeps the line short and leaves the environment to the details", () => {
    const line = resumeSummaryLine(
      {
        stage: "connector_drafting",
        active_target: { kind: "connector", name: "Reporting API", environment: "prod" },
      },
      de,
      day,
    );
    expect(line).toContain("Reporting API");
    expect(line).not.toContain("prod");
  });

  test("reads the next action off the same stage, in German", () => {
    for (const entry of STAGES) {
      const action = resumeNextAction(entry.stage, de);
      expect(action, `${entry.stage} has no next action`).toBeTruthy();
      expect(action).not.toMatch(/^(Resolve|Probe|Save|Preview|Commit|Describe|Continue)\b/);
    }
    expect(new Set(STAGES.map((entry) => resumeNextAction(entry.stage, de))).size).toBe(
      STAGES.length,
    );
  });

  test("labels every real stage instead of calling six of seven ready", () => {
    const labels = STAGES.map((entry) => resumeStageLabel(entry.stage, de));
    expect(new Set(labels).size).toBe(STAGES.length);
    expect(labels).not.toContain(translate("de", "chat.context.ready"));
  });

  test("a pending question is not said a second time under the title", () => {
    for (const tool_name of ["ask_user_text", "ask_user_confirm", "ask_user_choice"]) {
      const line = resumeSummaryLine(
        {
          stage: "awaiting_approval",
          active_target: { kind: "connector", name: "Reporting API" },
          pending_approval: { tool_name },
        },
        de,
        day,
      );
      expect(line, tool_name).not.toMatch(/wartet|Antwort|Rückfrage|offen gelassen/i);
      expect(line).toContain("Reporting API");
    }
  });

  test("a conversation that has not started carries no line under its title", () => {
    expect(resumeSummaryLine(null, de, day)).toBeNull();
    expect(resumeSummaryLine(undefined, en, day)).toBeNull();
  });

  test("keeps the English catalog usable for an English reader", () => {
    expect(resumeSummaryLine({ stage: "connector_saved", active_target: null }, en, day)).toBe(
      translate("en", "chat.resume.connectorSaved"),
    );
  });
});

test("business choices are questions rather than authority requests in the chat header", () => {
  for (const t of [de, en]) {
    const line = resumeSummaryLine(
      { stage: "awaiting_approval", pending_approval: { tool_name: "ask_user_choice" } },
      t,
      day,
    );
    expect(line).not.toMatch(/Freigabe|approval/i);
  }
});

describe("a chat opened for a run", () => {
  const run = {
    stage: "run_focus",
    active_target: { kind: "workflow", name: "Wachstumsbericht" },
    focused_run: { recorded_at: "2026-09-01T08:00:00.000Z" },
  };

  test("says it investigates that run, with its workflow and date, never that it saved", () => {
    const line = resumeSummaryLine(run, de, day);
    expect(line).toBe("Du untersuchst den Run von „Wachstumsbericht“ vom 2026-09-01.");
    expect(line).not.toContain("gespeichert");
    expect(resumeSummaryLine(run, en, day)).toBe(
      "You are looking into the run of “Wachstumsbericht” from 2026-09-01.",
    );
  });

  test("names the stage and the next step for the run", () => {
    expect(resumeStageLabel("run_focus", de)).toBe("Run wird untersucht");
    expect(resumeNextAction("run_focus", de)).toContain("Run");
  });

  test("a run without a known workflow name still reads as a sentence", () => {
    expect(
      resumeSummaryLine({ ...run, active_target: { kind: "workflow", name: null } }, de, day),
    ).toBe("Du untersuchst einen Run vom 2026-09-01.");
  });
});
