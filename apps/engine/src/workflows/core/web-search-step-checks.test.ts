import { describe, expect, test } from "bun:test";
import {
  checkJsonSchemaContract,
  compileJsonSchemaContract,
} from "../../execution/json-schema-contract.ts";
import { validateWorkflowDef } from "./validator.ts";
import { webSearchEmptyValue, webSearchSchemaAdmission } from "./web-search-step-checks.ts";

const listingSchema = {
  type: "array",
  items: {
    type: "object",
    required: ["title", "url"],
    properties: { title: { type: "string" }, url: { type: "string" } },
  },
};

const offerSchema = {
  type: ["object", "null"],
  required: ["offers_zero_percent"],
  properties: { offers_zero_percent: { type: "boolean" } },
};

const checkWebSearchSchemaAdmission = (schema: Record<string, unknown>) =>
  webSearchSchemaAdmission(schema, {
    compile: compileJsonSchemaContract,
    accepts: (value, candidate) => {
      const check = checkJsonSchemaContract(value, candidate, "output_schema");
      return check.ok && check.valid;
    },
  });

const listings = {
  type: "array",
  items: {
    type: "object",
    required: ["title", "url"],
    properties: { title: { type: "string" }, url: { type: "string" } },
  },
};

function watcher(step: Record<string, unknown>) {
  return {
    name: "hymer-watch",
    steps: [
      {
        id: "search",
        kind: "web_search",
        query: "used Hymer ML-T 580 dealers near Berlin",
        connection: "OpenAI",
        output_schema: listings,
        ...step,
      },
    ],
  };
}

describe("saving a workflow with a web_search step", () => {
  test("a step whose output_schema admits its empty value is saved", () => {
    const result = validateWorkflowDef(
      watcher({
        instructions: "Score each listing from 0 to 100.",
        max_results: 5,
        allowed_domains: ["mobile.de"],
      }),
    );
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  test("an array schema with minItems 1 is refused with a message naming []", () => {
    const result = validateWorkflowDef(watcher({ output_schema: { ...listings, minItems: 1 } }));
    expect(result.ok).toBe(false);
    const error = result.errors.find((e) => e.path === "steps.search.output_schema");
    expect(error?.message).toContain("must admit the empty value []");
  });

  test("an object schema without null is refused with a message naming null", () => {
    const result = validateWorkflowDef(
      watcher({
        output_schema: { type: "object", properties: { offers: { type: "boolean" } } },
      }),
    );
    expect(result.ok).toBe(false);
    const error = result.errors.find((e) => e.path === "steps.search.output_schema");
    expect(error?.message).toContain("must admit the empty value null");
  });

  test("an output_schema that does not compile is refused", () => {
    const result = validateWorkflowDef(watcher({ output_schema: { type: "no-such-type" } }));
    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => e.path)).toContain("steps.search.output_schema");
  });

  test("credentials and secrets in query or instructions are refused", () => {
    const result = validateWorkflowDef(
      watcher({
        query: "search ${cred.github.token}",
        instructions: "use ${secret.me.erp.password}",
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => e.path).sort()).toEqual([
      "steps.search.instructions",
      "steps.search.query",
    ]);
  });

  test("a step without connection is refused by the schema", () => {
    const result = validateWorkflowDef(watcher({ connection: undefined }));
    expect(result.ok).toBe(false);
  });
});

describe("web_search declared empty value", () => {
  test("is [] for an array schema and null otherwise", () => {
    expect(webSearchEmptyValue(listingSchema)).toEqual([]);
    expect(webSearchEmptyValue(offerSchema)).toBeNull();
    expect(webSearchEmptyValue({ type: "object" })).toBeNull();
  });

  test("admits schemas that accept their empty value", () => {
    expect(checkWebSearchSchemaAdmission(listingSchema)).toEqual({ ok: true, empty: [] });
    expect(checkWebSearchSchemaAdmission(offerSchema)).toEqual({ ok: true, empty: null });
  });

  test("refuses an array schema with minItems 1 and names the empty value", () => {
    const result = checkWebSearchSchemaAdmission({ ...listingSchema, minItems: 1 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("web_search_schema_rejects_empty");
    expect(result.message).toContain("[]");
    expect(result.message).toContain("minItems");
  });

  test("refuses an object schema that does not admit null", () => {
    const result = checkWebSearchSchemaAdmission({ type: "object" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("web_search_schema_rejects_empty");
    expect(result.message).toContain("null");
  });

  test("refuses a schema that does not compile", () => {
    const result = checkWebSearchSchemaAdmission({ type: "array", minItems: "one" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("web_search_schema_invalid");
  });
});
