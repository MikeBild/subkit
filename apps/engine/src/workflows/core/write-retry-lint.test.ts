import { describe, expect, test } from "bun:test";
import { validateWorkflowDef } from "./validator.ts";
import { WRITE_RETRY_ON_STATUS_RULE } from "./write-retry-lint.ts";

const workflow = (step: Record<string, unknown>) => ({
  name: "orders",
  steps: [{ kind: "request", id: "order", url: "https://api.example.com/orders", ...step }],
});

describe("retry_on_status on a write step", () => {
  test("the review shows a notice that the engine ignores it", () => {
    const result = validateWorkflowDef(workflow({ method: "POST", retry_on_status: [503] }));
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([
      expect.objectContaining({
        path: "steps.order.retry_on_status",
        rule_id: WRITE_RETRY_ON_STATUS_RULE,
      }),
    ]);
    expect(result.warnings?.[0]?.message).toContain("never repeated");
  });

  test("a read step that sets it gets no notice", () => {
    expect(validateWorkflowDef(workflow({ method: "GET", retry_on_status: [409] })).warnings).toBe(
      undefined,
    );
  });

  test("a write step without it gets no notice", () => {
    expect(validateWorkflowDef(workflow({ method: "POST" })).warnings).toBe(undefined);
  });
});
