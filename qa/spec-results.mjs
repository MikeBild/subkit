import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Dependency-free writer for versioned QA spec-results. */
export function createSpecResults({ file, release }) {
  const cases = [];
  function startCase({ id, title, steps }) {
    if (!id || !title || !Array.isArray(steps) || steps.length === 0) throw new TypeError("case id, title and one or more steps are required");
    const testCase = { id, title, status: "running", started_at: new Date().toISOString(), steps: steps.map(({ id: stepId, action, expected }) => ({ id: stepId, action, expected, actual: null, status: "unexecuted", evidence: [] })) };
    cases.push(testCase); return testCase;
  }
  function completeStep(testCase, stepId, { actual, status = "passed", evidence = [] } = {}) {
    if (!["passed", "failed", "blocked", "inconclusive"].includes(status)) throw new TypeError("unsupported step status " + status);
    const step = testCase.steps.find((item) => item.id === stepId);
    if (!step) throw new Error("unknown step " + stepId + " in case " + testCase.id);
    step.actual = actual; step.status = status; step.evidence = evidence; step.finished_at = new Date().toISOString(); return step;
  }
  function markRemaining(testCase, status, reason) {
    for (const step of testCase.steps.filter((item) => item.status === "unexecuted")) completeStep(testCase, step.id, { status, actual: { reason } });
  }
  function finishCase(testCase, status) {
    if (!["passed", "failed", "blocked", "inconclusive"].includes(status)) throw new TypeError("unsupported case status " + status);
    testCase.status = status; testCase.finished_at = new Date().toISOString(); return testCase;
  }
  // A failure is captured in this case only; sibling runCase calls always continue.
  // blocked is reserved for unavailable prerequisites, not assertion failures.
  async function runCase(definition, body) {
    const testCase = startCase(definition);
    try {
      await body({
        pass: (id, actual, evidence) => completeStep(testCase, id, { actual, evidence }),
        fail: (id, actual, evidence) => completeStep(testCase, id, { status: "failed", actual, evidence }),
        block: (id, reason, evidence) => completeStep(testCase, id, { status: "blocked", actual: { reason }, evidence }),
      });
      if (testCase.steps.some((step) => step.status === "failed")) finishCase(testCase, "failed");
      else if (testCase.steps.some((step) => step.status === "blocked")) { markRemaining(testCase, "blocked", "case prerequisite unavailable"); finishCase(testCase, "blocked"); }
      else if (testCase.steps.every((step) => step.status === "passed")) finishCase(testCase, "passed");
      else { markRemaining(testCase, "inconclusive", "case finished without an observation"); finishCase(testCase, "inconclusive"); }
    } catch (error) {
      const step = testCase.steps.find((item) => item.status === "unexecuted") ?? testCase.steps.at(-1);
      completeStep(testCase, step.id, { status: "failed", actual: { error: error instanceof Error ? error.name : "unknown" } });
      markRemaining(testCase, "inconclusive", "not run after case failure"); finishCase(testCase, "failed");
    }
    return testCase;
  }
  function write(extra = {}) {
    mkdirSync(dirname(file), { recursive: true });
    const payload = { schema_version: 1, release, cases, ...extra };
    writeFileSync(file, JSON.stringify(payload, null, 2) + "\n", { mode: 0o600 }); return payload;
  }
  return { cases, startCase, completeStep, markRemaining, finishCase, runCase, write, hasFailures: () => cases.some((testCase) => testCase.status === "failed") };
}
