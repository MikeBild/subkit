import { describe, expect, test } from "bun:test";
import { runIsLive, runRail } from "./run-rail";

const names = ["Kontext", "GitHub", "Bericht", "Mail senden", "Ablage"];
const nameOf = (index: number) => names[index] ?? `Schritt ${index + 1}`;

describe("a live run", () => {
  test("waiting for a device, an external service or the budget is still live", () => {
    for (const status of [
      "queued",
      "running",
      "waiting_for_device",
      "waiting_for_mcp_task",
      "waiting_budget",
    ])
      expect(runIsLive(status)).toBe(true);
  });

  test("finished, failed, stopped and uncertain runs are not live, so they can be rerun", () => {
    for (const status of ["succeeded", "failed", "aborted", "cancelled", "timed_out", "uncertain"])
      expect(runIsLive(status)).toBe(false);
  });
});

describe("the run rail", () => {
  test("a running run marks its open step and fills the planned rest", () => {
    const rail = runRail({
      status: "running",
      steps: [{ status: "succeeded" }, { status: "succeeded" }, { status: "running" }],
      planned: 5,
      nameOf,
    });
    expect(rail.state).toBe("running");
    expect(rail.steps.map((step) => step.state)).toEqual([
      "done",
      "done",
      "active",
      "pending",
      "pending",
    ]);
    expect(rail.current).toEqual({ number: 3, total: 5, name: "Bericht" });
  });

  test("a run waiting for its device shows a service wait, not a finished run", () => {
    const rail = runRail({
      status: "waiting_for_device",
      steps: [{ status: "succeeded" }, { status: "succeeded" }],
      planned: 3,
      nameOf,
    });
    expect(rail.state).toBe("service");
    expect(rail.steps.map((step) => step.state)).toEqual(["done", "done", "pending"]);
    const noPlan = runRail({
      status: "waiting_for_device",
      steps: [{ status: "succeeded" }],
      planned: null,
      nameOf,
    });
    expect(noPlan.steps.map((step) => step.state)).toEqual(["active"]);
  });

  test("a failed run names the step that failed", () => {
    const rail = runRail({
      status: "failed",
      steps: [
        { status: "succeeded" },
        { status: "succeeded" },
        { status: "succeeded" },
        { status: "failed" },
      ],
      planned: 5,
      nameOf,
    });
    expect(rail.state).toBe("failed");
    expect(rail.steps.map((step) => step.state)).toEqual([
      "done",
      "done",
      "done",
      "failed",
      "pending",
    ]);
    expect(rail.current).toEqual({ number: 4, total: 5, name: "Mail senden" });
  });

  test("a held step waits; a stopped run reads as stopped, not failed", () => {
    expect(
      runRail({ status: "running", steps: [{ status: "running", held: true }], planned: 1, nameOf })
        .steps[0]?.state,
    ).toBe("waiting");
    expect(runRail({ status: "aborted", steps: [], planned: 3, nameOf }).state).toBe("stopped");
    expect(
      runRail({ status: "succeeded", steps: [{ status: "succeeded" }], planned: 1, nameOf })
        .current,
    ).toBeNull();
  });
});
