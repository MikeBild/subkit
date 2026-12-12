import { describe, expect, test } from "bun:test";
import type { components } from "@cli-core/engine-api/openapi";
import { directStart } from "./direct-start";

type InputSchema = components["schemas"]["WorkflowInputSchemaResponse"];

describe("a run requested together with the grant", () => {
  test("a workflow without inputs starts right away, with no second click", () => {
    const none: InputSchema = { source: "none", schema: null };
    expect(directStart(none)).toEqual({ kind: "start", input: undefined });
  });

  test("inputs that all have defaults start right away with those defaults", () => {
    const declared: InputSchema = {
      source: "declared",
      schema: {
        type: "object",
        properties: { title: { type: "string", default: "Notiz notiz-ja" } },
        required: ["title"],
      },
    };
    expect(directStart(declared)).toEqual({ kind: "start", input: { title: "Notiz notiz-ja" } });
  });

  test("a required input without a value opens the run form instead", () => {
    const declared: InputSchema = {
      source: "declared",
      schema: {
        type: "object",
        properties: { recipient: { type: "string" } },
        required: ["recipient"],
      },
    };
    expect(directStart(declared)).toEqual({ kind: "ask" });
  });

  test("it waits until the input schema arrived", () => {
    expect(directStart(undefined)).toEqual({ kind: "wait" });
  });
});
