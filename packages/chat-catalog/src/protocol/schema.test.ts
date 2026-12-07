import { describe, expect, test } from "bun:test";
import functionResponse from "./fixtures/function_response.json";
import initialState from "./fixtures/initial_state_validation.json";
import rendererMessages from "./fixtures/renderer_messages.json";
import {
  parseAgentMessage,
  parseAgentStream,
  serializeAgentMessage,
  validateAgentMessage,
  validateRendererMessage,
} from "./parse.ts";
import { BASIC_CATALOG_ID } from "./schema.ts";

interface Case {
  description: string;
  valid: boolean;
  data: unknown;
}

describe("official A2UI v1.0 test cases", () => {
  for (const item of initialState.tests as Case[]) {
    test(`agent → renderer: ${item.description}`, () => {
      expect(validateAgentMessage(item.data, { catalogIdFor: () => BASIC_CATALOG_ID }).ok).toBe(
        item.valid,
      );
    });
  }
  for (const item of [...rendererMessages.tests, ...functionResponse.tests] as Case[]) {
    test(`renderer → agent: ${item.description}`, () => {
      expect(validateRendererMessage(item.data).ok).toBe(item.valid);
    });
  }
});

describe("SubKit catalog boundary", () => {
  test("custom components validate against subkit.dev/catalog/v1", () => {
    const message = {
      version: "1.0",
      createSurface: {
        surfaceId: "card-1",
        catalogId: "subkit.dev/catalog/v1",
        components: [
          { id: "root", component: "FlowDiagram", steps: { "@path": "/steps" }, label: "Flow" },
        ],
      },
    };
    expect(validateAgentMessage(message).ok).toBe(true);
    const basicOnly = {
      ...message,
      createSurface: { ...message.createSurface, catalogId: BASIC_CATALOG_ID },
    };
    const refused = validateAgentMessage(basicOnly);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.code).toBe("UNKNOWN_COMPONENT");
  });

  test("component props are strict and report a JSON Pointer to the problem", () => {
    const result = validateAgentMessage({
      version: "1.0",
      updateComponents: {
        surfaceId: "s",
        components: [{ id: "root", component: "DataTable", table: { columns: [], rows: [] } }],
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toStartWith("/updateComponents/components/0");
  });

  test("version must be 1.0 and v0.9 theme is refused", () => {
    expect(validateAgentMessage({ version: "0.9", deleteSurface: { surfaceId: "s" } }).ok).toBe(
      false,
    );
    expect(
      validateAgentMessage({
        version: "1.0",
        createSurface: { surfaceId: "s", theme: { primaryColor: "#000" } },
      }).ok,
    ).toBe(false);
  });

  test("serialize and parse round-trip; bad JSON is a typed error", () => {
    const message = { version: "1.0", deleteSurface: { surfaceId: "s" } } as const;
    const text = serializeAgentMessage(message);
    expect(text.ok && parseAgentMessage(text.value)).toEqual({ ok: true, value: message });
    expect(parseAgentMessage("{nope")).toMatchObject({
      ok: false,
      error: { code: "INVALID_JSON" },
    });
  });

  test("a JSONL stream reports the failing line", () => {
    const stream = [
      JSON.stringify({ version: "1.0", createSurface: { surfaceId: "s" } }),
      "",
      JSON.stringify({ version: "1.0", updateDataModel: { surfaceId: "s" } }),
    ].join("\n");
    expect(parseAgentStream(stream)).toMatchObject({ ok: false, error: { line: 3 } });
  });
});
