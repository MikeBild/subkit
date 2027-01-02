import { describe, expect, test } from "bun:test";
import { AssertionError } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  errorText,
  explainUnreached,
  installRecipe,
  nextModelCall,
  PLACEHOLDER_CONNECTOR,
  unboundRefusalFailures,
  verdictFor,
  withFixedVariables,
} from "../exploratory/recipes-monday/recipe-harness.mjs";

type Step = {
  kind: string;
  id: string;
  protocol?: string;
  url?: string;
  path?: string;
  connector_id?: string;
  graphql?: { query: string; variables?: Record<string, unknown> };
};
type Recipe = {
  slug: string;
  required_connectors: { placeholder: string; template: string }[];
  workflow: { steps: Step[] };
};

const root = join(import.meta.dir, "../..");
const templates = JSON.parse(
  readFileSync(join(root, "apps/engine/src/connectors/templates.json"), "utf8"),
) as { slug: string; recipes: Recipe[] }[];
const connector = "7c1f4d1e-3a52-4f7b-9d36-0f2f4c8f9a10";

const USED = {
  monday: ["list-boards", "create-item", "update-item-column"],
  shopify: ["shop-info", "list-orders", "list-products"],
  asana: [
    "me",
    "list-workspaces",
    "list-projects",
    "list-tasks",
    "get-task",
    "list-users",
    "update-task",
    "add-comment",
  ],
};

function shipped(template: string, slug: string): Recipe {
  const found = templates
    .find((entry) => entry.slug === template)
    ?.recipes.find((entry) => entry.slug === slug);
  if (!found) throw new Error(`${template}/${slug} is missing from the catalog`);
  return found;
}

describe("bug #1800: the recipe journeys install the shipped recipes as the product does", () => {
  for (const [template, slugs] of Object.entries(USED)) {
    for (const slug of slugs) {
      test(`${template}/${slug} changes only the declared connector placeholder`, () => {
        const recipe = shipped(template, slug);
        const installed = installRecipe(recipe, template, connector);
        expect(installed.steps.map((step) => step.connector_id)).toEqual(
          recipe.workflow.steps.map(() => connector),
        );
        const restored = JSON.parse(
          JSON.stringify(installed).replaceAll(connector, PLACEHOLDER_CONNECTOR),
        );
        expect(restored).toEqual(recipe.workflow);
      });
    }
  }

  test("a url, a foreign connector, an undeclared recipe and the placeholder itself are refused", () => {
    const recipe = shipped("shopify", "shop-info");
    const [step] = recipe.workflow.steps;
    const withStep = (change: Partial<Step>) => ({
      ...recipe,
      workflow: { steps: [{ ...step!, ...change }] },
    });
    const url = "$" + "{connector.shopify.base_url}/shop.json";
    expect(() => installRecipe(withStep({ url }), "shopify", connector)).toThrow();
    expect(() =>
      installRecipe(withStep({ connector_id: connector }), "shopify", connector),
    ).toThrow();
    expect(() => installRecipe(withStep({ path: "//evil" }), "shopify", connector)).toThrow();
    expect(() =>
      installRecipe({ ...recipe, required_connectors: [] }, "shopify", connector),
    ).toThrow();
    expect(() => installRecipe(recipe, "asana", connector)).toThrow();
    expect(() => installRecipe(recipe, "shopify", PLACEHOLDER_CONNECTOR)).toThrow();
  });

  test("the configured control replaces every input variable with its literal value", () => {
    const installed = installRecipe(shipped("monday", "create-item"), "monday", connector);
    const input = { board_id: 101, group_id: "handoff", item_name: "Friday shipment" };
    expect(withFixedVariables(installed, input).steps[0]?.graphql?.variables).toEqual({
      b: 101,
      g: "handoff",
      n: "Friday shipment",
    });
    expect(() => withFixedVariables(installed, { board_id: 101 })).toThrow();
  });
});

describe("bug #1800: the scripted model reaches a workflow tool beyond the provider limit", () => {
  const invocation = {
    marker: "board-1",
    tool: "wf_qa-monday-list-boards-stock",
    args: { a: 1 },
    requested: [] as string[],
  };
  const user = { role: "user", content: "Run this synthetic board operation. Reference board-1" };
  const offer = (...names: string[]) => names.map((name) => ({ function: { name } }));
  const used = (name: string) => ({ role: "assistant", tool_calls: [{ function: { name } }] });
  const search = "search_available_tools";

  test("calls the offered workflow tool directly", () => {
    const tools = offer(search, invocation.tool);
    expect(nextModelCall({ messages: [user], tools }, invocation)).toEqual({
      id: "call_board-1",
      name: invocation.tool,
      args: { a: 1 },
    });
  });

  test("searches once for a tool that is not offered, then calls it", () => {
    expect(nextModelCall({ messages: [user], tools: offer(search) }, invocation)).toEqual({
      id: "search_board-1",
      name: search,
      args: { query: invocation.tool },
    });
    const messages = [user, used(search)];
    expect(nextModelCall({ messages, tools: offer(search) }, invocation)).toBeNull();
    const loaded = { messages, tools: offer(search, invocation.tool) };
    expect(nextModelCall(loaded, invocation)?.name).toBe(invocation.tool);
  });

  test("never repeats the workflow, never calls an unoffered tool, ignores other requests", () => {
    const tools = offer(search, invocation.tool);
    expect(
      nextModelCall({ messages: [user, used(invocation.tool)], tools }, invocation),
    ).toBeNull();
    const done = { ...invocation, requested: [invocation.tool] };
    expect(nextModelCall({ messages: [user], tools }, done)).toBeNull();
    expect(
      nextModelCall({ messages: [user], tools: offer("run_workflow") }, invocation),
    ).toBeNull();
    expect(nextModelCall({ messages: [user] }, invocation)).toBeNull();
    const other = [{ role: "user", content: "Hello" }];
    expect(nextModelCall({ messages: other, tools }, invocation)).toBeNull();
    expect(nextModelCall({ messages: [user], tools }, undefined)).toBeNull();
  });
});

describe("bug #1800: a stopped or contradicted journey says so", () => {
  const assertion = new AssertionError({ message: "wrong order" });

  test("only a wrong answer or an unapproved effect of the product is a failure", () => {
    expect(verdictFor(assertion, "run")).toBe("failed");
    expect(verdictFor(assertion, "readback")).toBe("failed");
    expect(verdictFor(assertion, "effects")).toBe("failed");
    for (const stage of [
      "catalog",
      "bind",
      "save",
      "review",
      "activate",
      "prerequisite",
      undefined,
    ])
      expect(verdictFor(assertion, stage)).toBe("inconclusive");
    expect(verdictFor(new TypeError("x"), "readback")).toBe("inconclusive");
  });

  test("the error keeps the compared values, which an assertion prints on later lines", () => {
    const error = new AssertionError({ actual: 409, expected: 200, operator: "strictEqual" });
    expect(errorText(error)).toContain("409 !== 200");
    expect(errorText(error)).not.toContain("\n");
  });

  test("an early stop names its step and error on every case it did not reach", () => {
    const rows = [
      { id: "a", status: "passed" },
      { id: "b", status: "pending" },
    ];
    explainUnreached(rows, { stage: "sign-in", error: "Timeout" });
    expect(rows).toEqual([
      { id: "a", status: "passed" },
      {
        id: "b",
        status: "inconclusive",
        stopped_at: "sign-in",
        error: "Not reached: Timeout",
      } as (typeof rows)[number],
    ]);
  });

  test("the unbound recipe must be reported, refused and kept from the provider", () => {
    const refused = {
      issues: [{ code: "missing_binding" }],
      start: { http: 409, code: "prepared_credential_unavailable" },
      providerCalls: 0,
    };
    expect(unboundRefusalFailures(refused)).toEqual([]);
    expect(
      unboundRefusalFailures({ issues: [], start: { http: 200 }, providerCalls: 1 }),
    ).toHaveLength(3);
  });
});
