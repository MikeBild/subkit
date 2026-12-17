import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { evaluateJsBody } from "../conversations/js-transform-eval.ts";
import type { Db } from "../db/client.ts";
import { wrapEnvelope } from "../execution/engine/envelope.ts";
import { planStateWrite } from "../execution/state-write-plan.ts";
import { runTransformStep } from "../execution/steps/transform.ts";
import { RunLlmBudget } from "../llm/accounting/index.ts";
import { resolvePlaceholdersTypePreserving } from "../llm/substitution/resolver.ts";
import { pruneScopeForJs } from "../sandboxes/quickjs/scope-references.ts";
import { FROZEN_NOW, getTestNow, setTestNow } from "../test-helpers/determinism/clock.ts";
import { compileRequestBoundary } from "../workflows/request-boundary.ts";
import { RequestStepSchema } from "../workflows/types.ts";
import { getBuiltinTemplate, loadBuiltinTemplates } from "./templates.ts";

describe("stateful recipes — paths match the request step output (#534)", () => {
  beforeEach(() => setTestNow(() => FROZEN_NOW));
  afterEach(() => setTestNow(null));

  const transformCode = (templateSlug: string, recipeSlug: string) => {
    const recipe = getBuiltinTemplate(templateSlug)!.recipes.find((r) => r.slug === recipeSlug)!;
    const steps = recipe.workflow.steps as Array<{ kind: string; expression?: string }>;
    return steps.findLast((step) => step.kind === "transform")!.expression!;
  };
  const runTransform = (code: string, scope: Record<string, unknown>, workflowInput: unknown) =>
    evaluateJsBody({ code, scope: pruneScopeForJs(code, scope).scope, input: workflowInput });
  const envelope = (data: unknown) => wrapEnvelope({ data, duration_ms: 1, error: null });
  const isoInDays = (days: number) => new Date(getTestNow() + days * 86_400_000).toISOString();
  const deal = (id: string, dealstage: string, closedate: string) => ({
    id,
    properties: { dealname: `deal-${id}`, dealstage, closedate },
  });

  test("hubspot postmortem sweep returns only closed-lost deals due within N days", async () => {
    const outcome = await runTransform(
      transformCode("hubspot", "postmortem-due-in-n-days-via-state"),
      {
        deals_due: [
          deal("1", "closedlost", isoInDays(2)),
          deal("2", "closedwon", isoInDays(2)),
          deal("3", "closedlost", isoInDays(30)),
        ],
        $state: { last_postmortem_swept_at: null },
      },
      { days: 7 },
    );
    expect(outcome.ok).toBe(true);
    const value = (outcome as { value: { deals_in_window: number; deals: { id: string }[] } })
      .value;
    expect(value.deals_in_window).toBe(1);
    expect(value.deals.map((d) => d.id)).toEqual(["1"]);
  });

  test("hubspot counts a deal entering the window on a later sweep as new", async () => {
    const recipe = getBuiltinTemplate("hubspot")!.recipes.find(
      (r) => r.slug === "postmortem-due-in-n-days-via-state",
    )!;
    const steps = recipe.workflow.steps as Array<{
      id: string;
      kind: string;
      method?: string;
      path?: string;
      body?: unknown;
      expression?: string;
      state_write?: { value_path: string };
    }>;
    const candidates = [
      deal("entering", "closedlost", isoInDays(8)),
      deal("seen", "closedlost", isoInDays(3)),
      deal("won", "closedwon", isoInDays(3)),
    ];
    let prior: unknown = null;
    const sweep = async () => {
      const scope: Record<string, unknown> = { $state: { last_postmortem_sweep: prior } };
      for (const step of steps) {
        if (step.kind === "transform") {
          const outcome = await runTransform(step.expression!, scope, { days: 7 });
          expect(outcome.ok).toBe(true);
          scope[step.id] = envelope((outcome as { value: unknown }).value);
        } else if (step.kind === "request") {
          const resolved = await resolvePlaceholdersTypePreserving(step.body ?? {}, {
            tenant_id: "test",
            environment: "dev",
            db: {} as Db,
            scope,
            input: { days: 7 },
          });
          expect(resolved.unresolved).toEqual([]);
          const body = resolved.value as {
            filterGroups?: Array<{
              filters: Array<{
                propertyName: string;
                operator: string;
                value: string;
                highValue?: string;
              }>;
            }>;
          };
          expect(body.filterGroups![0]!.filters[1]).toMatchObject({
            value: String(getTestNow()),
            highValue: String(getTestNow() + 7 * 86_400_000),
          });
          const results = candidates.filter(
            (d) =>
              !step.path?.endsWith("/search") ||
              body.filterGroups!.some((group) =>
                group.filters.every((filter) => {
                  const value = d.properties[filter.propertyName as keyof typeof d.properties];
                  if (filter.operator === "EQ") return value === filter.value;
                  expect(filter.operator).toBe("BETWEEN");
                  const ms = Date.parse(value);
                  return ms >= Number(filter.value) && ms <= Number(filter.highValue);
                }),
              ),
          );
          scope[step.id] = envelope(results);
          const write = planStateWrite(results, step.state_write!.value_path);
          expect(write.write).toBe(true);
          if (write.write) prior = write.value;
        }
      }
      return (scope.shape_digest as ReturnType<typeof wrapEnvelope>).data;
    };
    expect(await sweep()).toMatchObject({ deals_in_window: 1, new_since_last_sweep: 1 });
    setTestNow(() => FROZEN_NOW + 86_400_000);
    expect(await sweep()).toMatchObject({
      deals_in_window: 2,
      new_since_last_sweep: 1,
      deals: [
        { id: "entering", seen_before: false },
        { id: "seen", seen_before: true },
      ],
    });
  });

  test("the digest uses the stored window start and rejects malformed search results", async () => {
    const code = transformCode("hubspot", "postmortem-due-in-n-days-via-state");
    const sweep_window = envelope({ from_ms: String(getTestNow() - 86400000) });
    const run = (data: unknown) =>
      runTransform(code, { sweep_window, deals_due: envelope(data), $state: {} }, {});
    expect(await run([])).toMatchObject({
      ok: true,
      value: { swept_at: isoInDays(-1), deals_in_window: 0 },
    });
    expect((await run({})).ok).toBe(false);
  });

  test("hubspot sweep compiles its body pagination boundary (#842)", () => {
    const recipe = getBuiltinTemplate("hubspot")!.recipes.find(
      (r) => r.slug === "postmortem-due-in-n-days-via-state",
    )!;
    const dealsDue = RequestStepSchema.parse(
      recipe.workflow.steps.find((step) => step.id === "deals_due"),
    );
    const origin = "https://example.test";
    const compiled = compileRequestBoundary(dealsDue, origin);
    expect(compiled.refusal).toBeUndefined();
    expect(dealsDue.boundary).toEqual({ variables: {}, max_body_bytes: 4096, max_calls: 1 });
    expect(compileRequestBoundary({ ...dealsDue, boundary: undefined }, origin).refusal).toBe(
      "no_boundary",
    );
    expect(compiled.boundary?.pagination).toEqual({
      params: ["after", "limit"],
      max_requests: 100,
      location: "body",
    });
    expect(dealsDue.pagination?.page_size).toBe(100);
  });

  test("hubspot sweep pages through every search result page (#842)", async () => {
    const recipe = getBuiltinTemplate("hubspot")!.recipes.find(
      (r) => r.slug === "postmortem-due-in-n-days-via-state",
    )!;
    const steps = recipe.workflow.steps as Array<{
      id: string;
      pagination?: Record<string, unknown>;
      state_write?: { value_path: string };
    }>;
    const dealsDue = steps.find((step) => step.id === "deals_due")!;
    expect(dealsDue.pagination).toMatchObject({
      strategy: "cursor",
      cursor_request_param: "after",
      cursor_response_path: "paging.next.after",
      parameter_location: "body",
      items_path: "results",
    });
    const mergedPages = Array.from({ length: 150 }, (_, index) =>
      deal(String(index), "closedlost", isoInDays(2)),
    );
    const outcome = await runTransform(
      transformCode("hubspot", "postmortem-due-in-n-days-via-state"),
      { deals_due: mergedPages, $state: { last_postmortem_sweep: null } },
      { days: 7 },
    );
    expect(outcome.ok).toBe(true);
    expect((outcome as { value: { deals_in_window: number } }).value.deals_in_window).toBe(150);
    const write = planStateWrite(mergedPages, dealsDue.state_write!.value_path);
    expect(write.write).toBe(true);
    expect(write.write && (write.value as unknown[]).length).toBe(150);
  });

  test("intercom nurture and stripe incremental transforms read the body directly", async () => {
    const intercom = await runTransform(
      transformCode("intercom", "trial-nurture-day-1-3-7-14-via-state"),
      { due_contacts: { type: "list", data: [{ id: "c1" }, { id: "c2" }] } },
      null,
    );
    expect(intercom.ok).toBe(true);
    expect((intercom as { value: { due_count: number } }).value.due_count).toBe(2);
    const stripe = await runTransform(
      transformCode("stripe", "incremental-charges-via-state"),
      {
        list_new: {
          object: "list",
          data: [
            { id: "ch_new", amount: 300 },
            { id: "ch_old", amount: 200 },
          ],
        },
      },
      null,
    );
    expect(stripe.ok).toBe(true);
    expect((stripe as { value: unknown }).value).toMatchObject({
      new_count: 2,
      newest_id: "ch_new",
      window_amount: 500,
    });
  });

  test("incremental charge summary reads the request envelope across a retry and a new charge", async () => {
    const expression = transformCode("stripe", "incremental-charges-via-state");
    const pages = [
      [
        { id: "ch_second", amount: 250 },
        { id: "ch_first", amount: 150 },
      ],
      [],
      [{ id: "ch_new", amount: 400 }],
    ];
    for (const data of pages) {
      const scope = {
        list_new: wrapEnvelope({
          data: { object: "list", data, has_more: false, url: "/v1/charges" },
          error: null,
          duration_ms: 1,
          request_meta: { status: 200 },
        }),
      };
      const step = {
        id: "summary",
        kind: "transform",
        language: "javascript",
        expression,
      } as const;
      const result = await runTransformStep({
        ctx: {
          started_at: new Date(getTestNow()),
          execution_id: "summary-replay",
          db: {} as Db,
          tenant_id: "test",
          workflow_id: "incremental",
          workflow_version_id: "version",
          workflow_slug: "incremental-charges-via-state",
          request_source: "chat",
          execution_mode: "dev",
          trace_id: null,
          depth: 0,
          parent_execution_id: null,
          persist_workflow_refs: false,
          llm_budget: new RunLlmBudget(null),
          step,
          step_index: 1,
          step_row_id: "summary",
          signal: new AbortController().signal,
          scope,
        },
        step,
        scope,
        input: {},
      });
      expect(result.status, result.error?.message).toBe("succeeded");
      expect(result.output).toMatchObject({
        new_count: data.length,
        window_amount: data.reduce((total, row) => total + row.amount, 0),
      });
      expect((result.output as { newest_id?: string }).newest_id).toBe(data[0]?.id);
    }
  });

  test("a malformed charge page cannot look like an empty retry", async () => {
    const outcome = await runTransform(
      transformCode("stripe", "incremental-charges-via-state"),
      { list_new: { data: { object: "list", data: {} } } },
      null,
    );
    expect(outcome.ok).toBe(false);
  });

  test("no recipe reads a response envelope or writes an unresolvable state path", () => {
    const offenders = loadBuiltinTemplates().flatMap((template) =>
      template.recipes.flatMap((recipe) =>
        (recipe.workflow.steps as Array<Record<string, unknown>>).flatMap((step) => {
          const where = `${template.slug}/${recipe.slug}/${step.id}`;
          const expression = typeof step.expression === "string" ? step.expression : "";
          const valuePath = (step.state_write as { value_path?: string } | undefined)?.value_path;
          return [
            ...(/input\.scope\.[A-Za-z0-9_$]+\??\.(body|headers)\b|\['_state'\]/.test(expression)
              ? [`${where}: expression reads a response envelope`]
              : []),
            ...(valuePath && (/^(headers|body)\./.test(valuePath) || valuePath.includes("["))
              ? [`${where}: value_path ${valuePath}`]
              : []),
          ];
        }),
      ),
    );
    expect(offenders).toEqual([]);
  });
});

describe("stripe incremental recipe keeps its watermark on an empty page (#541)", () => {
  const stateWrite = () => {
    const recipe = getBuiltinTemplate("stripe")!.recipes.find(
      (r) => r.slug === "incremental-charges-via-state",
    )!;
    const steps = recipe.workflow.steps as Array<{
      id: string;
      state_write?: { key: string; value_path: string };
    }>;
    return steps.find((step) => step.id === "list_new")!.state_write!;
  };

  test("an empty page skips the write", () => {
    expect(planStateWrite({ object: "list", data: [] }, stateWrite().value_path)).toEqual({
      write: false,
    });
  });

  test("a non-empty page writes the newest charge id", () => {
    const page = { object: "list", data: [{ id: "ch_new" }, { id: "ch_old" }] };
    expect(planStateWrite(page, stateWrite().value_path)).toEqual({ write: true, value: "ch_new" });
  });

  test("an explicit null at the path is still written", () => {
    expect(planStateWrite({ data: [{ id: null }] }, stateWrite().value_path)).toEqual({
      write: true,
      value: null,
    });
  });
});
