import { describe, expect, test } from "bun:test";
import { modelSchemaViolations, schemaDeclaredPath } from "../core/model-step.ts";
import { failureModelDiagnostics, modelFailureDiagnostics } from "../core/sensitive-diagnostics.ts";
import { RequestMetaSchema } from "../request-meta-schema.ts";
import { sensitiveFailure, sensitiveRequestMeta } from "../sensitive-payload.ts";

const CANARY = "PRIVATE-MODEL-canary";

const report = {
  type: "object",
  required: ["has_content", "items"],
  properties: {
    has_content: { type: "boolean" },
    items: {
      type: "array",
      maxItems: 20,
      items: {
        type: "object",
        required: ["title", "summary"],
        properties: {
          title: { type: "string", maxLength: 10 },
          summary: { type: "string" },
        },
        additionalProperties: false,
      },
    },
  },
};

describe("a failed model step of a sensitive run keeps a code a person can act on", () => {
  test.each([
    "model_output_truncated",
    "model_output_invalid",
    "model_output_schema_invalid",
    "model_provider_error",
    "model_declined",
    "model_step_timeout",
  ])("%s stays readable with a fixed message and never the engine's words", (code) => {
    const failure = sensitiveFailure(code, `answer for ${CANARY} was cut`);
    expect(failure.code).toBe(code);
    expect(failure.message).not.toBe("Sensitive execution failed.");
    expect(failure.message).not.toContain(CANARY);
  });

  test("a truncated answer names max_output_tokens as the next step", () => {
    expect(sensitiveFailure("model_output_truncated").message).toContain("max_output_tokens");
  });

  test("an unknown LLM code still collapses to the opaque code", () => {
    expect(sensitiveFailure("llm_provider_error", CANARY).code).toBe("sensitive_execution_failure");
  });
});

describe("model diagnostics keep only facts that cannot carry data", () => {
  test("finish reason, token counts and provider kind pass, everything else is dropped", () => {
    expect(
      modelFailureDiagnostics({
        finish_reason: "length",
        output_tokens: 1024,
        max_output_tokens: 1024,
        provider_error_kind: "overloaded",
        text_excerpt: CANARY,
        violations: [{ path: `output_schema/${CANARY}`, message: CANARY }],
        needs: [{ question: CANARY }],
      }),
    ).toEqual({
      finish_reason: "length",
      output_tokens: 1024,
      max_output_tokens: 1024,
      provider_error_kind: "overloaded",
    });
  });

  test("values outside the allowed sets are dropped", () => {
    expect(
      modelFailureDiagnostics({
        finish_reason: CANARY,
        output_tokens: -1,
        max_output_tokens: 1.5,
        provider_error_kind: CANARY,
        schema_violations: [
          { path: `/${CANARY} x`, keyword: "maxLength" },
          { path: "/items/0", keyword: CANARY },
        ],
      }),
    ).toBeNull();
  });

  test("the sensitive request meta of a model step carries the model block only", () => {
    const meta = sensitiveRequestMeta(null, {
      code: "model_output_truncated",
      message: `cut at ${CANARY}`,
      details: {
        finish_reason: "length",
        output_tokens: 1024,
        max_output_tokens: 1024,
        text_excerpt: CANARY,
      },
    });
    expect(meta).toEqual({
      driver: "sensitive",
      model: { finish_reason: "length", output_tokens: 1024, max_output_tokens: 1024 },
    });
    expect(RequestMetaSchema.safeParse(meta).success).toBe(true);
    expect(JSON.stringify(meta)).not.toContain(CANARY);
    expect(failureModelDiagnostics(null, meta)).toEqual({
      finish_reason: "length",
      output_tokens: 1024,
      max_output_tokens: 1024,
    });
  });
});

describe("schema paths name only what the output_schema declares", () => {
  test("declared properties and array indexes stay, an undeclared key turns into *", () => {
    expect(schemaDeclaredPath("/items/3/title", report)).toBe("/items/3/title");
    expect(schemaDeclaredPath(`/items/3/${CANARY}`, report)).toBe("/items/3/*");
    expect(schemaDeclaredPath(`/${CANARY}/nested`, report)).toBe("/*");
    expect(schemaDeclaredPath("", report)).toBe("");
  });

  test("violations of a model answer report the path and keyword, never the value", () => {
    const violations = modelSchemaViolations(
      {
        has_content: true,
        items: [{ title: `${CANARY} is far too long`, [CANARY]: CANARY }],
      },
      report,
    );
    expect(violations).toEqual(
      expect.arrayContaining([
        { path: "/items/0/title", keyword: "maxLength" },
        { path: "/items/0", keyword: "additionalProperties" },
        { path: "/items/0/summary", keyword: "required" },
      ]),
    );
    expect(JSON.stringify(violations)).not.toContain(CANARY);
  });
});
