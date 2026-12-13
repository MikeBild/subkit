import { describe, expect, test } from "bun:test";
import { de as ui } from "@ui/i18n/de";
import { en as uiEn } from "@ui/i18n/en";
import { translate } from "@/lib/i18n";
import {
  compactHistoryRun,
  finishedRuns,
  panelHistoryRun,
  weekCountQuery,
  weekSuccessRate,
} from "./workflow-run-views";

const t = (key: Parameters<typeof translate>[1]) => translate("de", key);
const runs = [
  { id: "sent", status: "succeeded", held_effects: false },
  { id: "held", status: "succeeded", held_effects: true },
  { id: "failed", status: "failed", held_effects: false },
  { id: "live", status: "running", held_effects: false },
];

describe("workflow run views", () => {
  test("both pages name a held run held and never done", () => {
    const held = runs[1];
    if (!held) throw new Error("fixture");
    expect(compactHistoryRun(held, t)).toEqual({
      id: "held",
      outcome: "held",
      note: "Gehalten · nichts geschrieben",
    });
    expect(panelHistoryRun(held, t)).toEqual({
      id: "held",
      tone: "warning",
      pulse: false,
      label: "Gehalten · nichts geschrieben",
    });
  });

  test("a sent run reads the same on the full page as in the compact list", () => {
    const sent = runs[0];
    if (!sent) throw new Error("fixture");
    expect(compactHistoryRun(sent, t).outcome).toBe("success");
    expect(panelHistoryRun(sent, t).label).toBe(ui.runs.outcome.success);
    expect(panelHistoryRun(sent, (key) => translate("en", key)).label).toBe(
      uiEn.runs.outcome.success,
    );
  });

  test("only finished runs enter the compact history", () => {
    expect(finishedRuns(runs).map((run) => run.id)).toEqual(["sent", "held", "failed"]);
  });

  test("the week counts ask for the same statuses the rate leaves out", () => {
    expect(weekCountQuery("total")).toEqual({});
    expect(weekCountQuery("failed")).toEqual({ status: "failed,timed_out,aborted" });
    expect(weekCountQuery("finished")).toEqual({ status: "succeeded,failed,timed_out,aborted" });
    expect(weekCountQuery("held")).toEqual({ status: "succeeded", held_effects: "true" });
    expect(weekCountQuery("trial")).toEqual({
      status: "succeeded",
      held_effects: "false",
      hold_writes: "true",
    });
    expect(weekSuccessRate({ finished: 3, failed: 1, held: 1, trial: 0 })).toBe(50);
    expect(weekSuccessRate({ finished: 4, failed: 1, held: 1, trial: 1 })).toBe(50);
  });
});
