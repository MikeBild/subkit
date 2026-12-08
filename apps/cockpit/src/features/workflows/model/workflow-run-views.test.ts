import { describe, expect, test } from "bun:test";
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
    expect(panelHistoryRun({ id: "x", status: "succeeded" }, t).label).toBe("Fertig");
  });

  test("only finished runs enter the compact history", () => {
    expect(finishedRuns(runs).map((run) => run.id)).toEqual(["sent", "held", "failed"]);
  });

  test("the week counts ask for the same statuses the rate leaves out", () => {
    expect(weekCountQuery("total")).toEqual({});
    expect(weekCountQuery("failed")).toEqual({ status: "failed,timed_out,aborted" });
    expect(weekCountQuery("finished")).toEqual({
      status: "succeeded,failed,timed_out,aborted",
    });
    expect(weekCountQuery("held")).toEqual({ status: "succeeded", held_effects: "true" });
    expect(weekSuccessRate({ finished: 3, failed: 1, held: 1 })).toBe(50);
  });
});
