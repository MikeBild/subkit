import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import {
  appointmentCriterion,
  decisionGoals,
  selectGoals,
} from "../business-data/decision-goals.mjs";
import { receipt } from "../http-recovery/receipt.mjs";
import catalog from "../journeys/catalog.json";
import { selectedCases } from "./core/plan.ts";

const cancel = "api-caller-reuses-budgeted-unit-after-cancellation-request";
const gap = "appointment-rebook-dst-gap";
const ids = [cancel, gap];
const journeys = catalog.journeys;
const goals = () => decisionGoals();

for (const [index, id] of ids.entries()) {
  test(`AC-${index + 1}/AC-3: ${id} is automated in a catalog suite that --only selects`, () => {
    const journey = journeys.find((row) => row.id === id);
    expect(journey?.status).toBe("automated");
    const suite = catalog.suites[journey.suite];
    expect(suite.cases).toEqual([id]);
    expect(suite.kind).toBe("receipt");
    expect(suite.subjects).toContain("main");
    for (const subject of [{ kind: "main" }, { kind: "release" }])
      expect(selectedCases(catalog, journey.suite, subject, [id])).toEqual([
        id,
      ]);
  });

  test(`Edge: ${id} without Docker exits 77 with a blocked receipt`, async () => {
    const journey = journeys.find((row) => row.id === id);
    const suite = catalog.suites[journey.suite];
    const dir = mkdtempSync("/tmp/qa18-");
    try {
      writeFileSync(
        `${dir}/spec-results.json`,
        JSON.stringify({ cases: [{ id, status: "passed" }] }),
      );
      const child = Bun.spawn([...suite.command, dir], {
        env: {
          ...process.env,
          QA_RECOVERY_DOCKER: "/missing/docker",
          QA_BUSINESS_DOCKER: "/missing/docker",
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(await child.exited).toBe(77);
      expect(JSON.parse(readFileSync(`${dir}/spec-results.json`, "utf8")).cases).toEqual([
        { id, status: "blocked", reason: expect.stringContaining("Docker") },
      ]);
      expect(JSON.parse(readFileSync(`${dir}/teardown.json`, "utf8"))).toEqual({
        database_started: false,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("AC-1: the cancellation verdict keeps failures and needs complete readback", () => {
  const row = {
    id: cancel,
    status: "failed",
    expected: "fresh key accepted",
    actual: { replacement: { status: 409 } },
  };
  expect(receipt(cancel, { journeys: [row], missing: [] }).cases).toEqual([row]);
  expect(receipt(cancel, null).cases[0].status).toBe("inconclusive");
  expect(
    receipt(cancel, { journeys: [{ ...row, status: "passed" }], missing: ["trace"] }).cases[0]
      .status,
  ).toBe("inconclusive");
  expect(
    receipt(cancel, { journeys: [{ ...row, status: "passed" }], missing: [] }).cases[0].status,
  ).toBe("passed");
  expect(
    receipt(cancel, null, "AssertionError: expected 202, received 409").cases[0],
  ).toMatchObject({
    status: "failed",
    actual: expect.stringContaining("409"),
  });
});

test("AC-2: the DST-gap goal expects the literal criterion values", () => {
  expect(appointmentCriterion).toEqual({
    confirmed: "2026-03-08T03:30-05:00",
    instant: "2026-03-08T08:30:00Z",
    recipient: "2026-03-08T04:30-04:00",
  });
  const goal = goals().find((row) => row.id === gap);
  expect(JSON.parse(goal.expected)).toMatchObject(appointmentCriterion);
  expect(goal.rejectedInput).not.toHaveProperty("choice");
  expect(goal.input.choice).toBe("later");
});

test("AC-2: the independent consumer refuses a result that misses the criterion", async () => {
  const goal = goals().find((row) => row.id === gap);
  const good = JSON.parse(goal.expected);
  const observation = await goal.consumer(
    { result_markdown: JSON.stringify(good) },
    null,
    goal.input,
  );
  expect(observation.criterion).toEqual(appointmentCriterion);
  const earlier = {
    ...good,
    confirmed: "2026-03-08T01:30-06:00",
    instant: "2026-03-08T07:30:00Z",
    recipient: "2026-03-08T02:30-05:00",
  };
  await expect(
    goal.consumer({ result_markdown: JSON.stringify(earlier) }, null, goal.input),
  ).rejects.toThrow();
  const otherRecipient = { ...good, recipient: "2026-03-08T03:30-05:00" };
  await expect(
    goal.consumer({ result_markdown: JSON.stringify(otherRecipient) }, null, goal.input),
  ).rejects.toThrow();
});

test("AC-2/AC-3: the decisions harness runs only the requested journey", () => {
  const all = goals();
  expect(selectGoals(all, gap).map((row) => row.id)).toEqual([gap]);
  expect(selectGoals(all, "").map((row) => row.id)).toEqual(all.map((row) => row.id));
  expect(() => selectGoals(all, "no-such-journey")).toThrow(/no-such-journey/);
});

test("Rules: the DST-gap journey text is English", () => {
  const journey = journeys.find((row) => row.id === gap);
  const text = JSON.stringify(journey);
  expect(text).not.toMatch(/[äöüß]|Ortszeit|Korrektur|Terminoperator|Rücklesung/);
  expect(journey.criteria).toEqual([
    "The nonexistent local time is rejected. The correction yields 03:30 Chicago and 04:30 New York for the same point in time.",
  ]);
});
