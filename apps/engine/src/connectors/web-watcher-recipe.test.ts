import { describe, expect, test } from "bun:test";
import { cycleIssues, stepCycles } from "../workflows/core/definition.ts";
import { webSearchEmptyValue } from "../workflows/core/web-search-step-checks.ts";
import { type StepDef, WorkflowDefSchema } from "../workflows/types.ts";
import { validateWorkflowDef } from "../workflows/validator.ts";
import { getSolutionRecipe, loadSolutionRecipes } from "./solutions.ts";

const recipe = getSolutionRecipe("web-watcher-to-email");

function definition(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(recipe?.workflow)) as Record<string, unknown>;
}

function steps(def: Record<string, unknown>): StepDef[] {
  return WorkflowDefSchema.parse(def).steps;
}

function step<K extends StepDef["kind"]>(
  def: Record<string, unknown>,
  kind: K,
): Extract<StepDef, { kind: K }> {
  const found = steps(def).find((s) => s.kind === kind);
  if (!found) throw new Error(`no ${kind} step`);
  return found as Extract<StepDef, { kind: K }>;
}

function journey(def: Record<string, unknown>, cron: string, query: string, minScore: number) {
  const copy = JSON.parse(JSON.stringify(def)) as {
    trigger: { cron: string };
    steps: Array<{ id: string; expression?: string }>;
  };
  copy.trigger.cron = cron;
  const settings = copy.steps.find((s) => s.id === "settings");
  if (!settings) throw new Error("no settings step");
  settings.expression = `return { query: ${JSON.stringify(query)}, min_score: ${minScore}, recipient: 'watcher@example.com', sender: 'watcher@example.com', subject: 'New web watcher hits' };`;
  return copy as unknown as Record<string, unknown>;
}

describe("solution recipe: Web watcher → email", () => {
  test("ships as a built-in solution that needs only a Gmail connector", () => {
    expect(recipe).not.toBeNull();
    expect(recipe?.required_connectors.map((r) => r.template)).toEqual(["google-gmail"]);
    expect(recipe?.intent_keywords).toContain("notify only on new items");
  });

  test("validates the way saving does, with a daily schedule and empty results allowed", () => {
    const def = definition();
    expect(validateWorkflowDef(def).errors).toEqual([]);
    const parsed = WorkflowDefSchema.parse(def);
    expect(parsed.trigger).toMatchObject({ kind: "schedule", cron: "0 9 * * *" });
    expect(parsed.empty_result_ok).toBe(true);
    expect(parsed.max_llm_tokens_per_run).toBeGreaterThan(0);
  });

  test("combines web_search, a filter/score transform, notify_once and the Gmail send in order", () => {
    const def = definition();
    const order = steps(def).map((s) => `${s.id}:${s.kind}`);
    expect(order).toEqual([
      "settings:transform",
      "search:web_search",
      "score:transform",
      "fresh:notify_once",
      "has_new:branch",
      "build_mail:transform",
      "send_mail:request",
      "result:transform",
    ]);
    const search = step(def, "web_search");
    expect(webSearchEmptyValue(search.output_schema)).toEqual([]);
    const fresh = step(def, "notify_once");
    expect(fresh).toMatchObject({
      items_from: "score.data",
      key: "url",
      commit_after: "send_mail",
    });
    const send = steps(def).find((s) => s.id === "send_mail");
    expect(send).toMatchObject({
      kind: "request",
      method: "POST",
      path: "/users/me/messages/send",
      connector_id: recipe?.required_connectors[0]?.placeholder,
    });
    const branch = step(def, "branch");
    expect(branch.then_steps).toEqual(["build_mail", "send_mail"]);
  });

  test("J1 and J2 are the recipe with their own schedule, query and score threshold", () => {
    const def = definition();
    const j1 = journey(
      def,
      "0 9 * * *",
      "Does Tesla Germany currently offer 0% financing on a new Model Y?",
      1,
    );
    const j2 = journey(
      def,
      "0 8 * * *",
      "Newly listed used Hymer ML-T 570 or 580 at dealers within 150 km of Berlin",
      90,
    );
    for (const variant of [j1, j2]) expect(validateWorkflowDef(variant).errors).toEqual([]);
    expect(WorkflowDefSchema.parse(j2).trigger).toMatchObject({ cron: "0 8 * * *" });
  });

  test("an output_schema that forbids the empty list is refused on save", () => {
    const def = definition() as { steps: Array<{ id: string; output_schema?: object }> };
    const search = def.steps.find((s) => s.id === "search");
    if (!search?.output_schema) throw new Error("no search schema");
    search.output_schema = { ...search.output_schema, minItems: 1 };
    const messages = validateWorkflowDef(def).errors.map((e) => e.message);
    expect(messages.some((m) => m.includes("must admit the empty value []"))).toBe(true);
  });
});

test("bug #1771: every built-in solution passes the patch gate and the save validator", () => {
  const verdicts = loadSolutionRecipes().map((solution) => {
    const def = WorkflowDefSchema.parse(solution.workflow);
    return { slug: solution.slug, patch: stepCycles(def).cycles, save: cycleIssues(def) };
  });
  expect(verdicts.map((v) => v.slug)).toContain("web-watcher-to-email");
  expect(verdicts.filter((v) => v.patch.length > 0 || v.save.length > 0)).toEqual([]);
});
