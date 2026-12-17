import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  assessCustomerRetry,
  assessUnboundRefusal,
  customerRetryInvocations,
  DISTINCT_OPERATION_KEY,
  installRecipe,
  OPERATION_KEY,
  PLACEHOLDER_CONNECTOR,
  stepOfKind,
} from "../exploratory/recipes-stripe/plan.mjs";

// Bug #1512 (and the paired #1513/#1514): the Stripe journey submitted the catalog recipes with
// their placeholder connector, so the product correctly refused them (missing_binding,
// authority_effect_unbound, prepared_credential_unavailable). It also expected the email alone to
// deduplicate customers, while the recipe keys Stripe retries on input.idempotency_key (#542).

type Recipe = {
  slug: string;
  required_connectors?: { placeholder: string; template: string }[];
  workflow: {
    input_schema: { required: string[]; properties: Record<string, { pattern?: string }> };
    steps: {
      kind: string;
      id: string;
      connector_id?: string;
      path?: string;
      headers?: Record<string, string>;
    }[];
  };
};

const templates = JSON.parse(readFileSync("apps/engine/src/connectors/templates.json", "utf8")) as {
  slug: string;
  recipes: Recipe[];
}[];
const stripe = templates.find((template) => template.slug === "stripe");
const recipe = (slug: string) => {
  const found = stripe?.recipes.find((item) => item.slug === slug);
  if (!found) throw new Error(`stripe recipe ${slug} is missing from the catalog`);
  return found;
};
const connector = "7c1f4d1e-3a52-4f7b-9d36-0f2f4c8f9a10";
const email = "operator@example.invalid";

describe("bug #1512: the Stripe journey installs each released recipe against the fixture connector", () => {
  for (const slug of [
    "create-customer-idempotent",
    "list-invoices",
    "list-balance-transactions",
    "incremental-charges-via-state",
  ]) {
    test(`${slug} binds every request step and keeps the served definition otherwise`, () => {
      const served = recipe(slug);
      const definition = installRecipe(served, connector);
      for (const [index, step] of definition.steps.entries()) {
        const original = served.workflow.steps[index]!;
        if (step.kind === "request") {
          expect(step.connector_id).toBe(connector);
          expect({ ...step, connector_id: original.connector_id } as unknown).toEqual(original);
        } else {
          expect(step).toEqual(original);
        }
      }
      expect(JSON.stringify(definition)).not.toContain(PLACEHOLDER_CONNECTOR);
      expect(
        served.workflow.steps.some((step) => step.connector_id === PLACEHOLDER_CONNECTOR),
      ).toBe(true);
    });
  }

  test("an undeclared connector on a request step is refused instead of silently rebound", () => {
    const served = structuredClone(recipe("create-customer-idempotent"));
    stepOfKind(served.workflow, "request").connector_id = "11111111-1111-1111-1111-111111111111";
    expect(() => installRecipe(served, connector)).toThrow(/undeclared connector/);
  });

  test("the request step is found by kind, not by position (the customer recipe starts with a transform)", () => {
    const workflow = recipe("create-customer-idempotent").workflow;
    expect(workflow.steps[0]?.kind).toBe("transform");
    expect(stepOfKind(workflow, "request").id).toBe("create");
  });
});

describe("bug #1512: customer retries use one explicit operation key across invocations", () => {
  const invocations = customerRetryInvocations(email);

  test("caller replay, separate invocation and a distinct operation, all valid recipe input", () => {
    expect(invocations.map((item: { key: string }) => item.key)).toEqual([
      "same-caller-key",
      "same-caller-key",
      "separate-invocation",
      "distinct-operation",
    ]);
    expect(
      invocations.map((item: { input: { idempotency_key: string } }) => item.input.idempotency_key),
    ).toEqual([OPERATION_KEY, OPERATION_KEY, OPERATION_KEY, DISTINCT_OPERATION_KEY]);
    expect(OPERATION_KEY).toBe("customer-1001");
    const schema = recipe("create-customer-idempotent").workflow.input_schema;
    const pattern = new RegExp(schema.properties.idempotency_key?.pattern ?? "");
    for (const { input } of invocations as { input: Record<string, string> }[]) {
      for (const field of schema.required) expect(typeof input[field]).toBe("string");
      expect(input.email).toBe(email);
      expect(pattern.test(input.idempotency_key ?? "")).toBe(true);
    }
  });

  const call = (key: string) => ({ status: 200, form: { email }, idempotency_key: key });
  const passing = {
    email,
    attempts: [
      {
        invocation_key: "same-caller-key",
        id: "run-1",
        status: "succeeded",
        customer_ids: ["cus_1"],
      },
      {
        invocation_key: "same-caller-key",
        id: "run-1",
        status: "succeeded",
        customer_ids: ["cus_1"],
      },
      {
        invocation_key: "separate-invocation",
        id: "run-2",
        status: "succeeded",
        customer_ids: ["cus_1"],
      },
      {
        invocation_key: "distinct-operation",
        id: "run-3",
        status: "succeeded",
        customer_ids: ["cus_2"],
      },
    ],
    providerCalls: [call(OPERATION_KEY), call(OPERATION_KEY), call(DISTINCT_OPERATION_KEY)],
    customersBeforeDistinct: [{ id: "cus_1", object: "customer", email }],
    customers: [
      { id: "cus_1", object: "customer", email },
      { id: "cus_2", object: "customer", email },
    ],
  };

  test("a run that replays the caller key and reuses the customer passes every check", () => {
    expect(assessCustomerRetry(passing)).toEqual({
      checks: { caller_replay: true, customer_reuse: true, distinct_operation: true },
      failures: [],
    });
  });

  test("caller replay and customer reuse are judged separately", () => {
    const newRun = structuredClone(passing);
    newRun.attempts[1]!.id = "run-9";
    expect(assessCustomerRetry(newRun).checks).toEqual({
      caller_replay: false,
      customer_reuse: true,
      distinct_operation: true,
    });

    const duplicate = structuredClone(passing);
    duplicate.attempts[2]!.customer_ids = ["cus_2"];
    duplicate.customersBeforeDistinct.push({ id: "cus_2", object: "customer", email });
    expect(assessCustomerRetry(duplicate).checks).toEqual({
      caller_replay: true,
      customer_reuse: false,
      distinct_operation: false,
    });
  });

  test("an email-derived provider key no longer counts as the operation key", () => {
    const emailKeyed = structuredClone(passing);
    emailKeyed.providerCalls = emailKeyed.providerCalls.map((item) => ({
      ...item,
      idempotency_key: `create-customer:${email}`,
    }));
    expect(assessCustomerRetry(emailKeyed).checks.customer_reuse).toBe(false);
  });

  test("a distinct operation key for the same email must stay allowed", () => {
    const merged = structuredClone(passing);
    merged.attempts[3]!.customer_ids = ["cus_1"];
    merged.customers = merged.customers.slice(0, 1);
    expect(assessCustomerRetry(merged).checks.distinct_operation).toBe(false);
  });
});

describe("bug #1512: the unbound recipe stays refused as a negative control", () => {
  const reported = {
    slot: "unbound-refusal-control",
    review: { issues: [{ step_id: "create", code: "missing_binding" }], eligible: false },
    result: "blocked",
    diagnostic: {
      stage: "approve",
      expected_status: 201,
      actual_status: 409,
      code: "authority_effect_unbound",
    },
    attempts: [],
    provider_calls: [],
  };

  test("the refusal observed on v14.12.1 is the expected outcome", () => {
    expect(assessUnboundRefusal(reported)).toEqual([]);
  });

  test("an unbound write that reaches the provider or gets approved fails the control", () => {
    expect(assessUnboundRefusal({ ...reported, provider_calls: [{ status: 200 }] })).not.toEqual(
      [],
    );
    expect(
      assessUnboundRefusal({ ...reported, result: "executed", diagnostic: undefined }),
    ).not.toEqual([]);
    expect(
      assessUnboundRefusal({ ...reported, review: { issues: [], eligible: true } }),
    ).not.toEqual([]);
  });
});

test("bug #1512: the journey uses the bound plan and no email-derived idempotency key", () => {
  const journey = readFileSync("qa/exploratory/recipes-stripe/journey.mjs", "utf8");
  expect(journey).toContain("./plan.mjs");
  expect(journey).not.toContain("'create-customer:'+email");
  expect(journey).not.toContain("definition.steps[0]");
});

test("bug #1514: the Stripe fixture honours ending_before so the stock watermark recipe can be judged", async () => {
  const { spawn } = await import("node:child_process");
  const { createServer } = await import("node:net");
  const port = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === "object" && address ? address.port : 0));
    });
  });
  const fixture = spawn("node", ["qa/exploratory/recipes-stripe/fixture.mjs"], {
    env: { ...process.env, FIXTURE_LISTEN_PORT: String(port) },
    stdio: "ignore",
  });
  const base = `http://127.0.0.1:${port}`;
  const ids = async (query: string) => {
    const response = await fetch(`${base}/v1/charges?${query}`);
    const body = (await response.json()) as { data?: { id: string }[]; has_more?: boolean };
    return {
      status: response.status,
      ids: body.data?.map((row) => row.id),
      has_more: body.has_more,
    };
  };
  try {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (
        await fetch(`${base}/_state`).then(
          () => true,
          () => false,
        )
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(await ids("limit=100")).toEqual({
      status: 200,
      ids: ["ch_second", "ch_first"],
      has_more: false,
    });
    expect(await ids("limit=100&ending_before=ch_second")).toEqual({
      status: 200,
      ids: [],
      has_more: false,
    });
    await fetch(`${base}/_new-charge`, { method: "POST" });
    expect(await ids("limit=100&ending_before=ch_second")).toEqual({
      status: 200,
      ids: ["ch_new"],
      has_more: false,
    });
    expect(await ids("limit=1&ending_before=ch_first")).toEqual({
      status: 200,
      ids: ["ch_second"],
      has_more: true,
    });
    expect(await ids("limit=100&starting_after=ch_new")).toEqual({
      status: 200,
      ids: ["ch_second", "ch_first"],
      has_more: false,
    });
    expect((await ids("limit=100&ending_before=")).status).toBe(400);
    expect((await ids("limit=100&ending_before=ch_new&starting_after=ch_first")).status).toBe(400);
  } finally {
    fixture.kill();
  }
});
