import { describe, expect, test } from "bun:test";
import { normalizeProviderToolSchema } from "@shared/json-schema.ts";
import { asSchema, type JSONSchema7, jsonSchema, tool } from "ai";
import Ajv from "ajv";
import fc from "fast-check";
import { listTools } from "../../../conversations/tools/index.ts";
import { withConfirmMarkerProperties } from "../../../tools/policy.ts";
import { compatibleToolPalette } from "../tool-schema-compatibility.ts";
import recorded from "./__fixtures__/mcp-tools-list.json";
import golden from "./__fixtures__/mcp-tools-list.normalized.json";
import { STRICT_TOOL_PROFILES, strictProfileViolations } from "./strict-tool-profiles.ts";

const PROFILES = Object.keys(STRICT_TOOL_PROFILES);
const ajv = new Ajv({ strict: false, allErrors: false });

type Schema = Record<string, unknown>;

const NAMES = ["a", "b", "const", "type", "anyOf", "enum", "properties", "items"];
type Primitive = "string" | "integer" | "number" | "boolean";
const literalOf: Record<Primitive, fc.Arbitrary<unknown>> = {
  string: fc.constantFrom("x", "y", "z"),
  integer: fc.constantFrom(0, 1, 2),
  number: fc.constantFrom(0.5, 1.5, 2),
  boolean: fc.boolean(),
};
const primitive = fc.constantFrom<Primitive>("string", "integer", "number", "boolean");

function enumLeaf(typed: boolean): fc.Arbitrary<Schema> {
  return primitive.chain((type) =>
    fc.oneof(
      fc
        .uniqueArray(literalOf[type], { minLength: 1, maxLength: 3 })
        .map((values) => (typed ? { type, enum: values } : { enum: values })),
      literalOf[type].map((value) => (typed ? { type, const: value } : { const: value })),
      fc
        .tuple(fc.uniqueArray(literalOf[type], { minLength: 1, maxLength: 3 }), literalOf[type])
        .map(([values, value]) => ({ type, enum: [...new Set([...values, value])], const: value })),
    ),
  );
}

const leaf: fc.Arbitrary<Schema> = fc.oneof(
  primitive.map((type) => ({ type })),
  fc.boolean().chain(enumLeaf),
  fc.constant({ const: null }),
  fc.constant({ enum: ["x", 1, true] }),
  primitive.chain((type) =>
    fc
      .array(
        fc.oneof(
          fc.uniqueArray(literalOf[type], { minLength: 1, maxLength: 2 }).map((enumValues) => ({
            type,
            enum: enumValues,
          })),
          literalOf[type].map((value) => ({ type, const: value })),
        ),
        { minLength: 1, maxLength: 3 },
      )
      .map((anyOf) => ({ anyOf, description: "choice" })),
  ),
);

function schemaArbitrary(typedContainers: boolean) {
  return fc.letrec<{ node: Schema; object: Schema }>((self) => ({
    node: fc.oneof(
      { depthSize: "small", withCrossShrink: true },
      leaf,
      self("object"),
      self("node").map((items) => (typedContainers ? { type: "array", items } : { items })),
    ),
    object: fc
      .dictionary(fc.constantFrom(...NAMES), self("node"), { maxKeys: 4 })
      .chain((properties) =>
        fc.subarray(Object.keys(properties)).map((required) => ({
          ...(typedContainers ? { type: "object" } : {}),
          properties,
          ...(required.length > 0 ? { required } : {}),
        })),
      ),
  }));
}

function rootSchema(typedContainers: boolean): fc.Arbitrary<Schema> {
  return schemaArbitrary(typedContainers).object.map((root) => ({ ...root, type: "object" }));
}

const instance = fc.letrec<{ value: unknown }>((self) => ({
  value: fc.oneof(
    { depthSize: "small" },
    fc.constantFrom("x", "y", "z", 0, 1, 2, 0.5, 1.5, true, false, null),
    fc.array(self("value"), { maxLength: 3 }),
    fc.dictionary(fc.constantFrom(...NAMES), self("value"), { maxKeys: 4 }),
  ),
})).value;

function isSchema(value: unknown): value is Schema {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function valueFor(schema: unknown): fc.Arbitrary<unknown> {
  if (!isSchema(schema)) return instance;
  const options: fc.Arbitrary<unknown>[] = [instance];
  if (Object.hasOwn(schema, "const")) options.push(fc.constant(schema.const));
  if (Array.isArray(schema.enum) && schema.enum.length > 0)
    options.push(fc.constantFrom(...schema.enum));
  if (Array.isArray(schema.anyOf)) options.push(...schema.anyOf.map(valueFor));
  if (isSchema(schema.properties)) {
    const fields = Object.fromEntries(
      Object.entries(schema.properties).map(([name, sub]) => [name, valueFor(sub)]),
    );
    options.push(fc.record(fields), fc.record(fields), fc.record(fields, { requiredKeys: [] }));
  }
  if (Object.hasOwn(schema, "items"))
    options.push(fc.array(valueFor(schema.items), { maxLength: 3 }));
  return fc.oneof(...options);
}

function withValues(typedContainers: boolean) {
  return rootSchema(typedContainers).chain((input) =>
    fc.tuple(fc.constant(input), fc.array(valueFor(input), { minLength: 1, maxLength: 8 })),
  );
}

async function sentSchema(input: Schema): Promise<Schema | null> {
  const palette = await compatibleToolPalette({
    probe: tool({ inputSchema: jsonSchema(input as JSONSchema7) }),
  });
  const sent = palette.tools.probe;
  return sent ? ((await asSchema(sent.inputSchema).jsonSchema) as Schema) : null;
}

describe("normalised tool schemas satisfy every strict provider profile", () => {
  test.each(PROFILES)("%s accepts every generated tool schema", async (profile) => {
    await fc.assert(
      fc.asyncProperty(fc.boolean().chain(rootSchema), async (input) => {
        const sent = await sentSchema(input);
        expect(sent).not.toBeNull();
        expect(strictProfileViolations(profile, sent)).toEqual([]);
      }),
      { seed: 20_261_208, numRuns: 250 },
    );
  });

  test("normalisation accepts exactly the same arguments when containers are typed", () => {
    fc.assert(
      fc.property(withValues(true), ([input, values]) => {
        const before = ajv.compile(structuredClone(input));
        const after = ajv.compile(normalizeProviderToolSchema(structuredClone(input)) as object);
        for (const value of values) expect(after(value)).toBe(before(value));
      }),
      { seed: 20_261_208, numRuns: 250 },
    );
  });

  test("normalisation never accepts arguments the original schema rejects", () => {
    fc.assert(
      fc.property(withValues(false), ([input, values]) => {
        const before = ajv.compile(structuredClone(input));
        const after = ajv.compile(normalizeProviderToolSchema(structuredClone(input)) as object);
        for (const value of values) if (after(value)) expect(before(value)).toBe(true);
      }),
      { seed: 20_261_208, numRuns: 250 },
    );
  });

  test("normalisation is idempotent and leaves its input untouched", () => {
    fc.assert(
      fc.property(fc.boolean().chain(rootSchema), (input) => {
        const before = JSON.stringify(input);
        const once = normalizeProviderToolSchema(input);
        expect(JSON.stringify(input)).toBe(before);
        expect(normalizeProviderToolSchema(once)).toEqual(once);
      }),
      { seed: 20_261_208, numRuns: 250 },
    );
  });
});

describe("the real tool catalog reaches strict providers intact", () => {
  test.each(PROFILES)("%s accepts every conversation tool", async (profile) => {
    const tools = Object.fromEntries(
      listTools().map((entry) => [entry.name, tool({ inputSchema: entry.inputSchema })]),
    );
    const palette = await compatibleToolPalette(tools);
    expect(palette.omitted).toEqual([]);
    const violations: string[] = [];
    for (const [name, entry] of Object.entries(palette.tools)) {
      const sent = await asSchema(entry.inputSchema).jsonSchema;
      for (const violation of strictProfileViolations(profile, sent))
        violations.push(`${name}${violation}`);
    }
    expect(violations).toEqual([]);
  });
});

describe("recorded MCP connector schemas", () => {
  async function sentManifest(): Promise<Record<string, unknown>> {
    const tools = Object.fromEntries(
      recorded.tools.map((entry) => [
        entry.name,
        tool({
          inputSchema: jsonSchema(withConfirmMarkerProperties(entry.inputSchema) as JSONSchema7),
        }),
      ]),
    );
    const palette = await compatibleToolPalette(tools);
    expect(palette.omitted).toEqual([]);
    const out: Record<string, unknown> = {};
    for (const [name, entry] of Object.entries(palette.tools))
      out[name] = await asSchema(entry.inputSchema).jsonSchema;
    return out;
  }

  test.each(PROFILES)("%s accepts every recorded MCP tool", async (profile) => {
    const sent = await sentManifest();
    const violations = Object.entries(sent).flatMap(([name, schema]) =>
      strictProfileViolations(profile, schema).map((violation) => `${name}${violation}`),
    );
    expect(violations).toEqual([]);
  });

  test("the normalised manifest matches the golden output", async () => {
    expect(await sentManifest()).toEqual(golden);
  });
});
