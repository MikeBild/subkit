import { describe, expect, test } from "bun:test";
import { SETUP_JOBS } from "@shared/setup-jobs.ts";
import { sampleWorkflow } from "../sample-workflow.ts";

function run(expression: string, input: unknown): unknown {
  return new Function("input", expression)(input);
}

function sampleResult(job: (typeof SETUP_JOBS)[number]): unknown {
  const [rowsStep, resultStep] = sampleWorkflow(job, "en").steps;
  const data = run(rowsStep?.expression ?? "", {});
  return run(resultStep?.expression ?? "", { scope: { sample: { data } } });
}

describe("setup sample workflows", () => {
  test("every setup job has a sample that runs on its own rows", () => {
    for (const job of SETUP_JOBS) expect(sampleResult(job)).toBeDefined();
  });

  test("the morning brief lists today's meetings in order and counts unread mail", () => {
    expect(sampleResult("morningBrief")).toEqual({
      meetings: ["09:30 DEMO Weekly", "14:00 DEMO Review"],
      unread: 1,
      first_meeting: "09:30",
    });
    expect(sampleWorkflow("morningBrief", "de").name).toBe("Beispieldaten · Morgen-Briefing");
    expect(sampleWorkflow("morningBrief", "en").slug).toBe("sample-morning-brief");
  });
});
