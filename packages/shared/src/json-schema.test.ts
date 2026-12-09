import { describe, expect, test } from "bun:test";
import { normalizeProviderToolSchema } from "./json-schema.ts";

describe("AC-1 const becomes a one-value enum", () => {
  test("a typed const turns into a one-value enum", () => {
    expect(normalizeProviderToolSchema({ type: "string", const: "eq" })).toEqual({
      type: "string",
      enum: ["eq"],
    });
  });

  test("an existing enum keeps only the matching value", () => {
    expect(
      normalizeProviderToolSchema({ type: "string", enum: ["in", "nin"], const: "in" }),
    ).toEqual({ type: "string", enum: ["in"] });
  });

  test("an object const matches structurally", () => {
    expect(
      normalizeProviderToolSchema({ enum: [{ a: 1, b: 2 }, { a: 2 }], const: { b: 2, a: 1 } }),
    ).toEqual({ enum: [{ a: 1, b: 2 }], type: "object" });
  });

  test("const null stays untyped", () => {
    expect(normalizeProviderToolSchema({ const: null })).toEqual({ enum: [null] });
  });
});

describe("AC-2 anyOf of enum branches collapses", () => {
  test("same-typed enum branches become one typed enum with the union of values", () => {
    expect(
      normalizeProviderToolSchema({
        description: "priority",
        anyOf: [
          { type: "string", enum: ["low", "high"] },
          { type: "string", const: "urgent" },
          { type: "string", enum: ["high"] },
        ],
      }),
    ).toEqual({ description: "priority", type: "string", enum: ["low", "high", "urgent"] });
  });

  test("branches without a type collapse once their type is inferred", () => {
    expect(normalizeProviderToolSchema({ anyOf: [{ const: 1 }, { const: 2 }] })).toEqual({
      type: "integer",
      enum: [1, 2],
    });
  });

  test.each([
    [
      "mixed types",
      [
        { type: "string", enum: ["a"] },
        { type: "integer", enum: [1] },
      ],
    ],
    [
      "a branch with extra keywords",
      [
        { type: "string", enum: ["a"], title: "A" },
        { type: "string", enum: ["b"] },
      ],
    ],
    ["a non-enum branch", [{ type: "string", enum: ["a"] }, { type: "null" }]],
  ])("%s stays an anyOf", (_label, anyOf) => {
    expect(normalizeProviderToolSchema({ anyOf })).toEqual({ anyOf });
  });

  test("a parent type that differs keeps the anyOf", () => {
    const schema = { type: "number", anyOf: [{ type: "integer", enum: [1] }] };
    expect(normalizeProviderToolSchema(schema)).toEqual(schema);
  });
});

describe("AC-3 a missing type is inferred", () => {
  test.each([
    [{ enum: ["a", "b"] }, "string"],
    [{ enum: [1, 2] }, "integer"],
    [{ enum: [1, 2.5] }, "number"],
    [{ enum: [true] }, "boolean"],
    [{ enum: [[1], [2]] }, "array"],
    [{ properties: { a: { type: "string" } } }, "object"],
    [{ required: ["a"] }, "object"],
    [{ items: { type: "string" } }, "array"],
    [{ prefixItems: [{ type: "string" }] }, "array"],
  ])("%j gets type %s", (schema, type) => {
    expect(normalizeProviderToolSchema(schema)).toEqual({ ...schema, type });
  });

  test.each(["anyOf", "oneOf", "allOf"])("nothing is inferred next to %s", (key) => {
    const schema = {
      properties: { a: { type: "string" } },
      [key]: [{ required: ["a"] }, { required: ["b"] }],
    };
    expect((normalizeProviderToolSchema(schema) as Record<string, unknown>).type).toBeUndefined();
  });

  test.each([
    { enum: ["a"], not: { enum: ["b"] } },
    { enum: ["a"], $ref: "#/$defs/A" },
  ])("nothing is inferred next to not or $ref: %j", (schema) => {
    expect((normalizeProviderToolSchema(schema) as Record<string, unknown>).type).toBeUndefined();
  });

  test.each([{ enum: ["a", 1] }, { enum: ["a", null] }, { enum: [] }])(
    "enum values of mixed types infer nothing: %j",
    (schema) => {
      expect(normalizeProviderToolSchema(schema)).toEqual(schema);
    },
  );

  test("integer with whole-number enum values stays integer", () => {
    expect(normalizeProviderToolSchema({ type: "integer", enum: [1, 2] })).toEqual({
      type: "integer",
      enum: [1, 2],
    });
  });

  test("an existing type is never replaced", () => {
    expect(normalizeProviderToolSchema({ type: "number", enum: [1, 2] })).toEqual({
      type: "number",
      enum: [1, 2],
    });
  });
});

describe("AC-4 recursion follows schema keywords and treats maps as maps", () => {
  test("every subschema keyword is normalised", () => {
    const leaf = { const: "x" };
    const normalised = { enum: ["x"], type: "string" };
    const singles = ["additionalProperties", "items", "contains", "not", "if", "then", "else"];
    const maps = ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"];
    const lists = ["prefixItems", "oneOf", "allOf"];
    const build = (sub: unknown) => ({
      type: "object",
      ...Object.fromEntries(singles.map((key) => [key, sub])),
      ...Object.fromEntries(maps.map((key) => [key, { a: sub }])),
      ...Object.fromEntries(lists.map((key) => [key, [sub]])),
    });
    expect(normalizeProviderToolSchema(build(leaf))).toEqual(build(normalised));
  });

  test("property names that look like keywords stay properties", () => {
    expect(
      normalizeProviderToolSchema({
        type: "object",
        properties: {
          const: { type: "string" },
          type: { const: "page" },
          anyOf: { type: "boolean" },
          enum: { items: { type: "string" } },
        },
      }),
    ).toEqual({
      type: "object",
      properties: {
        const: { type: "string" },
        type: { enum: ["page"], type: "string" },
        anyOf: { type: "boolean" },
        enum: { items: { type: "string" }, type: "array" },
      },
    });
  });

  test("literal data is never rewritten", () => {
    const data = { const: "a", properties: { b: { const: 1 } } };
    expect(
      normalizeProviderToolSchema({
        type: "object",
        default: data,
        examples: [data],
        enum: [data],
      }),
    ).toEqual({ type: "object", default: data, examples: [data], enum: [data] });
  });

  test("the input is not mutated", () => {
    const schema = { type: "object", properties: { a: { const: "x" } } };
    const before = structuredClone(schema);
    normalizeProviderToolSchema(schema);
    expect(schema).toEqual(before);
  });

  test("boolean subschemas pass through", () => {
    expect(
      normalizeProviderToolSchema({ type: "object", additionalProperties: false, items: true }),
    ).toEqual({ type: "object", additionalProperties: false, items: true });
  });
});
