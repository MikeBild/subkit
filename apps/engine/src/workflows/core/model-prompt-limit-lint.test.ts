import { describe, expect, test } from "bun:test";
import { MODEL_PROMPT_LIMIT_RULE, modelPromptLimitWarnings } from "./model-prompt-limit-lint.ts";
import { validateWorkflowDef } from "./validator.ts";

const digestSchema = {
  type: "object",
  properties: {
    headline: { type: "string", maxLength: 200 },
    items: {
      type: "array",
      maxItems: 20,
      items: {
        type: "object",
        properties: { title: { type: "string", maxLength: 160 } },
      },
    },
  },
};

const step = (fields: Record<string, unknown>) => ({
  kind: "model",
  id: "generate_report",
  prompt: "Write the daily research report.",
  output_schema: digestSchema,
  max_output_tokens: 8000,
  ...fields,
});

describe("bug #1674: model step prompt limit hint", () => {
  test("saving warns when output_schema limits are missing from the prompt", () => {
    const result = validateWorkflowDef({ name: "daily-research", steps: [step({})] });
    expect(result.ok).toBe(true);
    const warnings = (result.warnings ?? []).filter((w) => w.rule_id === MODEL_PROMPT_LIMIT_RULE);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.path).toBe("steps.generate_report.prompt");
    const message = warnings[0]?.message ?? "";
    expect(message).toContain("generate_report");
    expect(message).toContain("items: at most 20 entries (maxItems)");
    expect(message).toContain("headline: at most 200 characters (maxLength)");
    expect(message).toContain("items[].title: at most 160 characters (maxLength)");
  });

  test("limits stated in the prompt or the system text stay quiet", () => {
    expect(
      modelPromptLimitWarnings([
        step({
          prompt: "Return at most 20 items, titles up to 160 characters.",
          system: "Keep the headline under 200 characters.",
        }),
      ] as never),
    ).toEqual([]);
  });

  test("only the limits the prompt misses are named; a digit run is not a match", () => {
    const [warning] = modelPromptLimitWarnings([
      step({
        prompt: "Return at most 20 items, headline under 2000 characters, titles under 160.",
      }),
    ] as never);
    expect(warning?.message).toContain("headline: at most 200 characters");
    expect(warning?.message).not.toContain("items: at most 20 entries");
    expect(warning?.message).not.toContain("title");
  });

  test("schemas without limits, other step kinds and odd schemas are quiet", () => {
    expect(
      modelPromptLimitWarnings([
        step({ output_schema: { type: "object", properties: { a: { type: "string" } } } }),
        { kind: "transform", id: "t", expression: "$" },
        step({ id: "odd", output_schema: { type: "array", maxItems: "many", items: true } }),
      ] as never),
    ).toEqual([]);
  });

  test("anyOf branches and tuple items are searched", () => {
    const [warning] = modelPromptLimitWarnings([
      step({
        output_schema: {
          anyOf: [{ type: "array", maxItems: 5, items: [{ type: "string", maxLength: 9 }] }],
        },
      }),
    ] as never);
    expect(warning?.message).toContain("at most 5 entries (maxItems)");
    expect(warning?.message).toContain("[0]: at most 9 characters (maxLength)");
  });
});
