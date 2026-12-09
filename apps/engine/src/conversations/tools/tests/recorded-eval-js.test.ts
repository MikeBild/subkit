import { describe, expect, test } from "bun:test";
import { runRecordedEval } from "../../recorded-eval.ts";
import { stepFingerprint } from "../../step-fingerprint.ts";
import type { DraftDocument } from "../../types.ts";

const fetchStep = () => ({
  id: "fetch",
  kind: "request",
  method: "GET",
  url: "https://example.com/items",
});

function evidenceFor(
  step: Record<string, unknown>,
  output_preview: unknown,
): DraftDocument["latest_preview"] {
  return {
    ok: true,
    step_id: String(step.id),
    summary: "ok",
    step_traces: [
      {
        step_id: String(step.id),
        kind: String(step.kind),
        status: "succeeded",
        fingerprint: stepFingerprint(step),
        output_preview,
        scope_at_step: {
          available_paths: ["items"],
          shape_summary: "object{items}",
          primary_data_path: "items",
        },
      },
    ],
  };
}

function jsTransform(expression: string): Record<string, unknown> {
  return { id: "shape", kind: "transform", language: "javascript", expression };
}

describe("runRecordedEval — javascript transform evaluation", () => {
  test("output_transform_function evaluates the recorded final step value as input", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [fetch],
        output_transform_function: "return { names: input.items.map((item) => item.name) };",
      },
      { latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }, { name: "Grace" }] }) },
    );

    const finding = report.expressions.find((f) => f.site === "output_transform_function");
    expect(finding?.status).toBe("ok");
    expect(finding?.value_preview).toEqual({ names: ["Ada", "Grace"] });
  });

  test("output_transform_function rejects input.scope because it receives only the final value", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [fetch],
        output_transform_function: "return input.scope.fetch.data.items;",
      },
      { latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }] }) },
    );

    const finding = report.expressions.find((f) => f.site === "output_transform_function");
    expect(finding?.status).toBe("eval_error");
    expect(report.ok).toBe(false);
  });

  test("output_transform_function remains unevaluated without a recorded final value", async () => {
    const report = await runRecordedEval(
      {
        steps: [fetchStep()],
        output_transform_function: "return input.items;",
      },
      { latest_preview: null },
    );

    const finding = report.expressions.find((f) => f.site === "output_transform_function");
    expect(finding?.status).toBe("not_evaluated");
    expect(finding?.message).toContain(
      "final workflow step has no fingerprint-valid recorded preview",
    );
  });

  test("output_transform_function does not certify a truncated final value", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [fetch],
        output_transform_function: "return (input.items ?? []).map((item) => item.name);",
      },
      { latest_preview: evidenceFor(fetch, { _truncated: true }) },
    );
    const finding = report.expressions.find((f) => f.site === "output_transform_function");
    expect(finding?.status).toBe("not_evaluated");
    expect(finding?.message).toContain("truncated recorded preview");
  });

  test("output_transform_function keeps a complete empty final value distinct", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [fetch],
        output_transform_function: "return (input.items ?? []).map((item) => item.name);",
      },
      { latest_preview: evidenceFor(fetch, { items: [] }) },
    );
    const finding = report.expressions.find((f) => f.site === "output_transform_function");
    expect(finding?.status).toBe("empty_result");
    expect(finding?.against_truncated_evidence).toBeUndefined();
  });

  test("a good function body evaluates against recorded scope via input.scope.<id>.data", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          jsTransform(
            "const items = input.scope.fetch.data.items;\nreturn items.map((i) => i.name);",
          ),
        ],
      },
      { latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }, { name: "Grace" }] }) },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("ok");
    expect(finding?.value_preview).toEqual(["Ada", "Grace"]);
    const ref = report.scope_refs.find(
      (r) => r.site === "steps.shape.expression" && r.referenced_step_id === "fetch",
    );
    expect(ref?.evidence).toBe("recorded");
    expect(report.ok).toBe(true);
    expect(report.next_actions).toEqual([]);
  });

  test("`input.input` is bound to the recorded workflow input", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          jsTransform(
            "return { first: input.scope.fetch.data.items[0].name, who: input.input.user };",
          ),
        ],
      },
      {
        latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }] }),
        input: { user: "mike" },
      },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("ok");
    expect(finding?.value_preview).toEqual({ first: "Ada", who: "mike" });
  });

  test("empty result over TRUNCATED evidence is non-blocking (against_truncated_evidence)", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          jsTransform(
            "return (input.scope.fetch.data.messages || []).flatMap((m) => m.payload?.parts || []);",
          ),
        ],
      },
      {
        latest_preview: evidenceFor(fetch, {
          messages: [
            '[omitted: 9123 chars · shape: object{id,payload} — get_raw_result(ref="raw_abc")]',
          ],
        }),
      },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("empty_result");
    expect(finding?.against_truncated_evidence).toBe(true);
    expect(report.ok).toBe(true);
    expect(report.next_actions).toContain("dry_run_workflow");
    expect(report.next_actions).not.toContain("dry_run_transform");
  });

  test("empty result over FULL evidence still blocks (no false-negative)", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          jsTransform("return (input.scope.fetch.data.messages || []).filter(() => false);"),
        ],
      },
      { latest_preview: evidenceFor(fetch, { messages: [{ id: "1" }, { id: "2" }] }) },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("empty_result");
    expect(finding?.against_truncated_evidence).toBeUndefined();
    expect(report.ok).toBe(false);
  });

  test("a syntax error yields compile_error with the sandbox's message", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          jsTransform(
            "const names = input.scope.fetch.data.items.map((i) => i.name;\nreturn names;",
          ),
        ],
      },
      { latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }] }) },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("compile_error");
    expect(typeof finding?.message).toBe("string");
    expect((finding?.message ?? "").length).toBeGreaterThan(0);
    expect(report.ok).toBe(false);
    expect(report.summary).toContain("JavaScript compile error");
    expect(report.next_actions).toContain("edit_workflow_patch");
  });

  test("a non-evaluable body (no scope refs) still gets a parse-only syntax check", async () => {
    const report = await runRecordedEval(
      { steps: [fetchStep(), jsTransform("const x = ;\nreturn x;")] },
      { latest_preview: null },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("compile_error");

    const clean = await runRecordedEval(
      { steps: [fetchStep(), jsTransform("return 42;")] },
      { latest_preview: null },
    );
    const cleanFinding = clean.expressions.find((f) => f.site === "steps.shape.expression");
    expect(cleanFinding?.status).toBe("not_evaluated");
    expect(cleanFinding?.message).toContain("syntax check only");
  });

  test("a throwing body yields eval_error with the runtime message", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          jsTransform("return input.scope.fetch.data.items.map((i) => i.missing.deep);"),
        ],
      },
      { latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }] }) },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("eval_error");
    expect((finding?.message ?? "").length).toBeGreaterThan(0);
    expect(report.ok).toBe(false);
  });

  test("an empty result over non-empty evidence yields empty_result with input.scope path candidates", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [fetch, jsTransform("return input.scope.fetch.data.wrong_field;")],
      },
      { latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }] }) },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("empty_result");
    expect(finding?.path_candidates).toContain("input.scope.fetch.data.items");
    expect(report.next_actions).toContain("dry_run_transform");
    expect(report.next_actions).not.toContain("suggest_jsonata_paths");
    expect(report.ok).toBe(false);
  });

  test("JSONata and JS sites coexist in one report without cross-talk", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          {
            id: "js_shape",
            kind: "transform",
            language: "javascript",
            expression: "return input.scope.fetch.data.items.length;",
          },
        ],
      },
      { latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }, { name: "Grace" }] }) },
    );
    expect(report.expressions.find((f) => f.site === "steps.js_shape.expression")?.status).toBe(
      "ok",
    );
    expect(report.ok).toBe(true);
  });

  test("validation_function checks a complete final value", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      { steps: [fetch], validation_function: "return input.items.length === 2;" },
      { latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }] }) },
    );
    expect(report.expressions.find((f) => f.site === "validation_function")?.status).toBe(
      "eval_error",
    );
  });
});

describe("recorded final validation", () => {
  const fetch = fetchStep();
  const definition = {
    steps: [fetch],
    output_transform_function: "return { count: input.items.length };",
    validation_function: "return input.count === 2;",
  };
  const full = evidenceFor(fetch, { items: [1, 2] })!;

  test("checks the transformed output rather than the last step payload", async () => {
    const report = await runRecordedEval(definition, { latest_preview: full });
    expect(
      report.expressions.find((finding) => finding.site === "validation_function")?.status,
    ).toBe("ok");
  });

  test("applies the JSONata output transform and output filters in runtime order", async () => {
    const report = await runRecordedEval(
      {
        steps: [fetch],
        output_transform: '{"count": $count(items), "internal": true}',
        response_filters: [{ target: "KEYS", action: "REMOVE", pattern: "^internal$" }],
        validation_function: 'return input.count === 2 && !("internal" in input);',
      },
      { latest_preview: full },
    );
    expect(
      report.expressions.find((finding) => finding.site === "validation_function")?.status,
    ).toBe("ok");
  });

  test("a failed output transform leaves no final output for validation", async () => {
    const report = await runRecordedEval(
      { ...definition, output_transform_function: 'throw new Error("synthetic transform error");' },
      { latest_preview: full },
    );
    expect(
      report.expressions.find((finding) => finding.site === "validation_function")?.status,
    ).toBe("not_evaluated");
  });

  test("does not validate redacted or partial step evidence", async () => {
    for (const preview of [{ ...full, redacted: true }, evidenceFor(fetch, { _truncated: true })]) {
      const report = await runRecordedEval(definition, { latest_preview: preview });
      expect(
        report.expressions.find((finding) => finding.site === "validation_function")?.status,
      ).toBe("not_evaluated");
    }
  });

  test("does not repair the validation rule or reject permitted non-false returns", async () => {
    const report = await runRecordedEval(
      { steps: [fetch], validation_function: "return null;" },
      { latest_preview: full },
    );
    expect(
      report.expressions.find((finding) => finding.site === "validation_function")?.status,
    ).toBe("ok");
  });
});

describe("recorded output contract", () => {
  const fetch = fetchStep();
  const output_schema = { type: "object", required: ["summary"] };
  const workflow = {
    steps: [fetch],
    output_schema,
    output_transform_function: "return input;",
    validation_function: "return true;",
  };

  test("an identity transform can pass validation while violating the output schema", async () => {
    const report = await runRecordedEval(workflow, {
      latest_preview: evidenceFor(fetch, { items: [1, 2] }),
    });
    expect(report.ok).toBe(false);
    expect(report.gates.output_contract?.status).toBe("violated");
    expect(
      report.expressions.find((finding) => finding.site === "validation_function")?.status,
    ).toBe("ok");
    expect(report.summary).toContain("violates output_schema");
  });

  test("checks the transformed output and distinguishes an invalid contract", async () => {
    const transformed = { ...workflow, output_transform_function: 'return { summary: "ok" };' };
    const evidence = { latest_preview: evidenceFor(fetch, { items: [1] }) };
    expect((await runRecordedEval(transformed, evidence)).gates.output_contract?.status).toBe(
      "passed",
    );
    expect(
      (await runRecordedEval({ ...transformed, output_schema: { type: "unknown" } }, evidence))
        .gates.output_contract?.status,
    ).toBe("invalid_schema");
  });

  test("reports incomplete or private evidence as unevaluated", async () => {
    for (const preview of [
      null,
      evidenceFor(fetch, { _truncated: true }),
      { ...evidenceFor(fetch, { summary: "ok" })!, redacted: true },
    ]) {
      const report = await runRecordedEval(workflow, { latest_preview: preview });
      expect(report.gates.output_contract?.status).toBe("not_evaluated");
    }
  });
});
