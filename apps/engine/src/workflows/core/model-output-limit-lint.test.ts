import { describe, expect, test } from "bun:test";
import {
  MODEL_OUTPUT_LIMIT_RULE,
  modelOutputLimitWarnings,
  modelOutputTokenFloor,
} from "./model-output-limit-lint.ts";
import { validateWorkflowDef } from "./validator.ts";

const researchReportSchema = {
  type: "object",
  required: ["headline", "items"],
  properties: {
    headline: { type: "string", maxLength: 200 },
    generated_on: { type: "string", format: "date" },
    items: {
      type: "array",
      maxItems: 20,
      items: {
        type: "object",
        required: ["title", "summary", "url", "relevance"],
        properties: {
          title: { type: "string", maxLength: 160 },
          summary: { type: "string", maxLength: 1200 },
          url: { type: "string" },
          relevance: { type: "string", enum: ["high", "medium", "low"] },
          score: { type: "number", minimum: 0, maximum: 100 },
          new: { type: "boolean" },
        },
      },
    },
  },
};

const workflow = (step: Record<string, unknown>) => ({
  name: "daily-research",
  steps: [
    {
      kind: "model",
      id: "generate_report",
      prompt: "Write the daily research report.",
      output_schema: researchReportSchema,
      ...step,
    },
  ],
});

describe("model step output limit hint", () => {
  test("the research report schema without max_output_tokens warns about the default", () => {
    const result = validateWorkflowDef(workflow({}));
    expect(result.ok).toBe(true);
    const warnings = result.warnings?.filter((w) => w.rule_id === MODEL_OUTPUT_LIMIT_RULE);
    expect(warnings).toEqual([
      expect.objectContaining({
        path: "steps.generate_report.max_output_tokens",
        rule_id: MODEL_OUTPUT_LIMIT_RULE,
      }),
    ]);
    const message = warnings?.[0]?.message ?? "";
    expect(message).toContain("generate_report");
    expect(message).toContain("default of 1,024");
    expect(message).toContain("model_output_truncated");
    expect(message).toContain("Set max_output_tokens to about 9,216");
  });

  test("an explicit limit of 1,024 warns and names it", () => {
    const [warning] = modelOutputLimitWarnings(
      workflow({ max_output_tokens: 1024 }).steps as never,
    );
    expect(warning?.message).toContain("max_output_tokens is 1,024");
  });

  test("a limit of 8,000 fits the research report schema", () => {
    const result = validateWorkflowDef(workflow({ max_output_tokens: 8000 }));
    expect(result.warnings?.filter((w) => w.rule_id === MODEL_OUTPUT_LIMIT_RULE) ?? []).toEqual([]);
  });

  test("the estimate stays between the limits of the real case", () => {
    const floor = modelOutputTokenFloor(researchReportSchema);
    expect(floor).toBeGreaterThan(1024 * 1.25);
    expect(floor).toBeLessThan(8000);
  });

  test("a small schema stays quiet under the default", () => {
    const steps = workflow({
      output_schema: {
        type: "object",
        properties: { sentiment: { enum: ["positive", "neutral", "negative"] } },
      },
    }).steps;
    expect(modelOutputLimitWarnings(steps as never)).toEqual([]);
  });

  test("unbounded strings and arrays count only what the schema guarantees", () => {
    expect(
      modelOutputTokenFloor({
        type: "object",
        properties: {
          notes: { type: "string" },
          tags: { type: "array", items: { type: "string", maxLength: 5000 } },
        },
      }),
    ).toBeLessThan(10);
  });

  test("a schema beyond the maximum asks to tighten the schema", () => {
    const steps = workflow({
      max_output_tokens: 32000,
      output_schema: {
        type: "array",
        maxItems: 200,
        items: { type: "string", maxLength: 1000 },
      },
    }).steps;
    const [warning] = modelOutputLimitWarnings(steps as never);
    expect(warning?.message).toContain("Even the maximum of 32,000 is too small");
  });

  test("a suggestion never exceeds the maximum", () => {
    const steps = workflow({
      output_schema: { type: "string", maxLength: 120_000 },
    }).steps;
    const [warning] = modelOutputLimitWarnings(steps as never);
    expect(warning?.message).toContain("Set max_output_tokens to about 32,000");
  });

  test("anyOf, const, nullable types, untyped containers and odd values are estimated", () => {
    expect(
      modelOutputTokenFloor({
        anyOf: [
          { type: "string", maxLength: 40 },
          { type: ["array", "null"], minItems: 2, items: { const: "abcdefgh" } },
        ],
      }),
    ).toBe(11);
    expect(modelOutputTokenFloor({ properties: { a: { type: "integer" } } })).toBe(5);
    expect(modelOutputTokenFloor({ items: { type: "boolean" }, maxItems: 4 })).toBe(7);
    expect(modelOutputTokenFloor({ type: "string", maxLength: -1 })).toBe(1);
    expect(modelOutputTokenFloor({ type: "object", properties: { a: true } })).toBe(2);
    expect(modelOutputTokenFloor({ $ref: "#/definitions/x" })).toBe(0);
    expect(modelOutputTokenFloor(null)).toBe(0);
  });

  test("deeply nested schemas stop at the depth guard", () => {
    let schema: Record<string, unknown> = { type: "string", maxLength: 4000 };
    for (let depth = 0; depth < 40; depth += 1)
      schema = { type: "array", maxItems: 1, items: schema };
    expect(modelOutputTokenFloor(schema)).toBeLessThan(100);
  });

  test("other step kinds are ignored", () => {
    expect(
      modelOutputLimitWarnings([{ kind: "transform", id: "t", expression: "$" }] as never),
    ).toEqual([]);
  });
});
