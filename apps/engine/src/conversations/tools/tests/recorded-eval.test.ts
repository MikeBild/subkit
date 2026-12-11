import { describe, expect, test } from "bun:test";
import { MISSING_EVIDENCE_NEXT_ACTIONS, runRecordedEval } from "../../recorded-eval.ts";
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

describe("runRecordedEval — compile findings", () => {
  test("reports a compile error for a bad JS transform body", async () => {
    const report = await runRecordedEval(
      {
        steps: [
          fetchStep(),
          { id: "shape", kind: "transform", language: "javascript", expression: "return items[;" },
        ],
      },
      { latest_preview: null },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("compile_error");
    expect(typeof finding?.message).toBe("string");
    expect((finding?.message ?? "").length).toBeGreaterThan(0);
    expect(report.ok).toBe(false);
    expect(report.next_actions).toContain("edit_workflow_patch");
  });
});

describe("runRecordedEval — evaluation against recorded evidence", () => {
  test("offers a first independent GET step before the full preview when its response shape is missing", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          {
            id: "shape",
            kind: "transform",
            language: "javascript",
            expression: "return input.scope.fetch.data.items.map((item) => item.name);",
          },
        ],
      },
      { latest_preview: null },
    );

    expect(report.missing_evidence).toContainEqual(
      expect.objectContaining({
        step_id: "fetch",
        next_action: MISSING_EVIDENCE_NEXT_ACTIONS.FIRST_READ_STEP,
      }),
    );
    expect(report.missing_evidence[0]?.reason).toContain("step_id `fetch`");
    expect(report.summary).toContain("dry_run_step");
    expect(report.next_actions).toContain("dry_run_step");
    expect(report.next_actions).not.toContain("dry_run_workflow");
  });

  test("keeps the full preview recommendation for sensitive, write, and dependent reads", async () => {
    const cases = [
      {
        name: "sensitive",
        workflow: {
          execution_privacy: "sensitive" as const,
          steps: [
            fetchStep(),
            {
              id: "shape",
              kind: "transform",
              language: "javascript",
              expression: "return input.scope.fetch.data.items;",
            },
          ],
        },
      },
      {
        name: "write",
        workflow: {
          steps: [
            { ...fetchStep(), method: "POST" },
            {
              id: "shape",
              kind: "transform",
              language: "javascript",
              expression: "return input.scope.fetch.data.items;",
            },
          ],
        },
      },
      {
        name: "declared write",
        workflow: {
          steps: [
            { ...fetchStep(), side_effects: "write" },
            {
              id: "shape",
              kind: "transform",
              language: "javascript",
              expression: "return input.scope.fetch.data.items;",
            },
          ],
        },
      },
      {
        name: "dependent",
        workflow: {
          steps: [
            { ...fetchStep(), url: "https://example.com/${input.scope.seed.data.id}" },
            {
              id: "shape",
              kind: "transform",
              language: "javascript",
              expression: "return input.scope.fetch.data.items;",
            },
          ],
        },
      },
    ];

    for (const { workflow } of cases) {
      const report = await runRecordedEval(workflow, { latest_preview: null });
      expect(report.missing_evidence[0]?.next_action).toBe(
        MISSING_EVIDENCE_NEXT_ACTIONS.PREVIEW_GAP,
      );
      expect(report.next_actions).toContain("dry_run_workflow");
      expect(report.next_actions).not.toContain("dry_run_step");
    }
  });

  test("requires supplied nested input for the offered first read", async () => {
    const workflow = {
      input_schema: {
        type: "object",
        properties: {
          customer: {
            type: "object",
            properties: { id: { type: "string" } },
            required: ["id"],
          },
        },
        required: ["customer"],
      },
      steps: [
        { ...fetchStep(), url: "https://example.com/items/${input.customer.id}" },
        {
          id: "shape",
          kind: "transform",
          language: "javascript",
          expression: "return input.scope.fetch.data.items;",
        },
      ],
    };
    const missing = await runRecordedEval(workflow, { latest_preview: null, input: null });
    expect(missing.next_actions).toContain("dry_run_workflow");
    expect(missing.next_actions).not.toContain("dry_run_step");

    const schemaDefaultOnly = await runRecordedEval(
      {
        ...workflow,
        input_schema: {
          type: "object",
          properties: {
            customer: {
              type: "object",
              properties: { id: { type: "string", default: "sample" } },
              required: ["id"],
            },
          },
          required: ["customer"],
        },
      },
      { latest_preview: null, input: null },
    );
    expect(schemaDefaultOnly.next_actions).toContain("dry_run_workflow");
    expect(schemaDefaultOnly.next_actions).not.toContain("dry_run_step");

    const supplied = await runRecordedEval(workflow, {
      latest_preview: null,
      input: { customer: { id: "known" } },
    });
    expect(supplied.next_actions).toContain("dry_run_step");
    expect(supplied.next_actions).not.toContain("dry_run_workflow");
  });

  test("evaluates a transform against fingerprint-valid recorded scope", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          {
            id: "shape",
            kind: "transform",
            language: "javascript",
            expression: "return input.scope.fetch.data.items.map((i) => i.name);",
          },
        ],
      },
      {
        latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }, { name: "Grace" }] }),
      },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("ok");
    expect(finding?.value_preview).toEqual(["Ada", "Grace"]);
    expect(report.ok).toBe(true);
    expect(report.gates.transform.ok).toBe(true);
    expect(report.next_actions).toEqual([]);
  });

  test("empty result over non-empty evidence yields path candidates", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          {
            id: "shape",
            kind: "transform",
            language: "javascript",
            expression: "return input.scope.fetch.data.wrong_field;",
          },
        ],
      },
      {
        latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }] }),
      },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("empty_result");
    expect(finding?.path_candidates).toContain("input.scope.fetch.data.items");
    expect(report.ok).toBe(false);
    expect(report.next_actions).toContain("dry_run_transform");
    expect(report.next_actions).not.toContain("suggest_jsonata_paths");
  });

  test("stale evidence (fingerprint mismatch) is reported and blocks evaluation", async () => {
    const fetch = fetchStep();
    const staleEvidence = evidenceFor(
      { ...fetch, url: "https://example.com/OLD" },
      { items: [{ name: "Ada" }] },
    );
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          {
            id: "shape",
            kind: "transform",
            language: "javascript",
            expression: "return input.scope.fetch.data.items;",
          },
        ],
      },
      { latest_preview: staleEvidence },
    );
    const ref = report.scope_refs.find(
      (r) => r.site === "steps.shape.expression" && r.referenced_step_id === "fetch",
    );
    expect(ref?.evidence).toBe("stale");
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("not_evaluated");
  });
});

describe("runRecordedEval — bare-iteration-identifier lint", () => {
  test("a bare iteration identifier in a `branch.when` JSONata slot is still linted", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          {
            id: "gate",
            for_each: "(sourceData) => sourceData.fetch.data.items",
            kind: "branch",
            when: "item.active = true",
            then_steps: [],
          },
        ],
      },
      { latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }] }) },
    );
    const finding = report.expressions.find((f) => f.site === "steps.gate.when");
    expect(finding?.status).toBe("eval_error");
    expect(finding?.message).toContain("`item`");
    expect(finding?.message).toContain("$item");
    expect(report.ok).toBe(false);
    expect(report.next_actions).toContain("edit_workflow_patch");
  });

  test("a JavaScript for_each transform is unaffected by the JSONata lint", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          {
            id: "shape",
            for_each: "(sourceData) => sourceData.fetch.data.items",
            kind: "transform",
            language: "javascript",
            expression: "const item = input.item; return item;",
          },
        ],
      },
      { latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }] }) },
    );
    const finding = report.expressions.find((f) => f.site === "steps.shape.expression");
    expect(finding?.status).toBe("not_evaluated");
  });
});

describe("runRecordedEval — gate verdicts as outcomes", () => {
  test("for_each transforms are compile-only (no $item context to evaluate against)", async () => {
    const fetch = fetchStep();
    const report = await runRecordedEval(
      {
        steps: [
          fetch,
          {
            id: "b",
            for_each: "(sourceData) => sourceData.fetch.data.items",
            kind: "transform",
            language: "javascript",
            expression:
              'return input.scope.$item.name + " / " + input.scope.fetch.data.items[0].name;',
          },
        ],
      },
      { latest_preview: evidenceFor(fetch, { items: [{ name: "Ada" }] }) },
    );
    const finding = report.expressions.find((f) => f.site === "steps.b.expression");
    expect(finding?.status).toBe("not_evaluated");
  });
});
