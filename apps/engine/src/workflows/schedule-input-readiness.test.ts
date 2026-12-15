import { describe, expect, test } from "bun:test";
import { declaredScheduleInputGaps } from "./schedule-input-readiness.ts";

const sendStep = {
  id: "send",
  kind: "request",
  method: "POST",
  url: "https://mail.example.test/send",
  body: { to: "${input.recipient}" },
};
const schedule = { kind: "schedule", cron: "0 6 * * *", tz: "Europe/Berlin" } as const;
const requiredRecipient = {
  type: "object",
  required: ["recipient"],
  properties: { recipient: { type: "string" } },
};

describe("declaredScheduleInputGaps", () => {
  test("names a required input that a declared schedule never supplies", () => {
    const gaps = declaredScheduleInputGaps({
      steps: [sendStep] as never,
      input_schema: requiredRecipient,
      trigger: schedule,
    });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]?.code).toBe("schedule_input_missing");
    expect(gaps[0]?.paths).toEqual(["$input.recipient"]);
  });

  test("still names a required input that only has a default, as the scheduler holds it too", () => {
    expect(
      declaredScheduleInputGaps({
        steps: [sendStep] as never,
        input_schema: {
          type: "object",
          required: ["recipient"],
          properties: { recipient: { type: "string", default: "owner@example.test" } },
        },
        trigger: schedule,
      }),
    ).toHaveLength(1);
  });

  test("accepts an optional input with a default", () => {
    expect(
      declaredScheduleInputGaps({
        steps: [sendStep] as never,
        input_schema: {
          type: "object",
          properties: { recipient: { type: "string", default: "owner@example.test" } },
        },
        trigger: schedule,
      }),
    ).toEqual([]);
  });

  test("ignores workflows without a declared schedule", () => {
    expect(
      declaredScheduleInputGaps({ steps: [sendStep] as never, input_schema: requiredRecipient }),
    ).toEqual([]);
  });

  test("ignores a schedule when the workflow needs no input", () => {
    expect(declaredScheduleInputGaps({ steps: [], trigger: schedule })).toEqual([]);
  });
});
