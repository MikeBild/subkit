import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  formatPointer,
  getAt,
  type JsonObject,
  type JsonValue,
  parsePointer,
  setAt,
} from "./json-pointer.ts";
import type { AgentMessage } from "./schema.ts";
import {
  applyA2uiMessage,
  applyA2uiMessages,
  EMPTY_RENDERER_STATE,
  type RendererState,
} from "./surface.ts";

const create = (surfaceId: string, dataModel: JsonObject = {}): AgentMessage => ({
  version: "1.0",
  createSurface: {
    surfaceId,
    catalogId: "subkit.dev/catalog/v1",
    components: [{ id: "root", component: "Text", text: { "@path": "/title" } }],
    dataModel,
  },
});
const update = (surfaceId: string, path: string | undefined, value: JsonValue): AgentMessage => ({
  version: "1.0",
  updateDataModel: path === undefined ? { surfaceId, value } : { surfaceId, path, value },
});

function stateOf(messages: AgentMessage[]): RendererState {
  return applyA2uiMessages(EMPTY_RENDERER_STATE, messages).state;
}

describe("json pointer", () => {
  test("escapes ~ and / per RFC 6901", () => {
    expect(parsePointer("/a~1b/c~0d")).toEqual(["a/b", "c~d"]);
    expect(formatPointer(["a/b", "c~d"])).toBe("/a~1b/c~0d");
    expect(parsePointer("/bad~2")).toBeNull();
    expect(parsePointer("relative")).toBeNull();
    expect(parsePointer("/")).toEqual([]);
  });

  test("creates missing containers and deletes with null", () => {
    const model = setAt({}, ["steps", "0", "status"], "running");
    expect(model).toEqual({ steps: [{ status: "running" }] });
    expect(setAt(model, ["steps", "0", "status"], null)).toEqual({ steps: [{}] });
    expect(setAt({ list: [1, 2, 3] }, ["list", "1"], null)).toEqual({ list: [1, 3] });
    expect(setAt({ list: [1] }, ["list", "-"], 2)).toEqual({ list: [1, 2] });
  });
});

describe("applyA2uiMessage", () => {
  test("createSurface twice for one id is an error and keeps the state", () => {
    const first = stateOf([create("card-1")]);
    const second = applyA2uiMessage(first, create("card-1"));
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.code).toBe("SURFACE_EXISTS");
    expect(second.state).toBe(first);
  });

  test("updates on unknown surfaces fail without throwing", () => {
    const result = applyA2uiMessage(EMPTY_RENDERER_STATE, update("missing", "/a", 1));
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.error).toMatchObject({ code: "SURFACE_NOT_FOUND", surfaceId: "missing" });
  });

  test("updateComponents upserts by id", () => {
    const state = stateOf([
      create("s"),
      {
        version: "1.0",
        updateComponents: {
          surfaceId: "s",
          components: [
            { id: "root", component: "Column", children: ["t"] },
            { id: "t", component: "Text", text: "hi" },
          ],
        },
      },
    ]);
    expect(state.surfaces.s?.components.root).toMatchObject({ component: "Column" });
    expect(Object.keys(state.surfaces.s?.components ?? {})).toEqual(["root", "t"]);
  });

  test("updateDataModel replaces the root, writes paths and deletes with null", () => {
    const state = stateOf([
      create("s", { keep: true, state: "open" }),
      update("s", "/state", "superseded"),
      update("s", "/steps/0/ms", 12),
      update("s", "/keep", null),
    ]);
    expect(state.surfaces.s?.dataModel).toEqual({ state: "superseded", steps: [{ ms: 12 }] });
    const replaced = applyA2uiMessage(state, update("s", undefined, { fresh: 1 }));
    expect(replaced.ok && replaced.state.surfaces.s?.dataModel).toEqual({ fresh: 1 });
    const slash = applyA2uiMessage(state, update("s", "/", { other: 2 }));
    expect(slash.ok && slash.state.surfaces.s?.dataModel).toEqual({ other: 2 });
  });

  test("deleteSurface removes the surface and its order slot", () => {
    const state = stateOf([
      create("a"),
      create("b"),
      { version: "1.0", deleteSurface: { surfaceId: "a" } },
    ]);
    expect(state.order).toEqual(["b"]);
    expect(state.surfaces.a).toBeUndefined();
  });

  test("function calls become effects and leave surfaces untouched", () => {
    const before = stateOf([create("s")]);
    const result = applyA2uiMessage(before, {
      version: "1.0",
      callRendererFunction: {
        surfaceId: "s",
        functionCallId: "c1",
        callFunction: {
          "@call": "formatDate",
          catalogId: "subkit.dev/catalog/v1",
          args: { value: "x", format: "d" },
        },
      },
    });
    expect(result.ok && result.state).toBe(before);
    expect(result.ok && result.effects[0]).toMatchObject({
      kind: "callRendererFunction",
      functionCallId: "c1",
    });
  });
});

const key = fc.oneof(
  fc.constantFrom("a", "b", "a/b", "~", "~1", "x~0y", "", "0", "1"),
  fc.string({ maxLength: 4 }),
);
const tokens = fc
  .array(key, { minLength: 1, maxLength: 4 })
  .filter((path) => !(path.length === 1 && path[0] === ""));
const leaf: fc.Arbitrary<JsonValue> = fc.oneof(
  fc.string({ maxLength: 5 }),
  fc.integer(),
  fc.boolean(),
);

describe("properties", () => {
  test("format and parse of pointers round-trip", () => {
    fc.assert(
      fc.property(tokens, (path) => expect(parsePointer(formatPointer(path))).toEqual(path)),
      { seed: 20261106, numRuns: 200 },
    );
  });

  test("a write is readable at the same pointer", () => {
    fc.assert(
      fc.property(tokens, leaf, (path, value) => {
        const state = stateOf([create("s"), update("s", formatPointer(path), value)]);
        const model = state.surfaces.s?.dataModel;
        const read = getAt(model, path);
        if (read !== undefined) expect(read).toEqual(value);
      }),
      { seed: 20261106, numRuns: 200 },
    );
  });

  test("writing then deleting an object key leaves the key absent", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 6 }), leaf, (name, value) => {
        const pointer = formatPointer(["bag", name]);
        const state = stateOf([
          create("s", { bag: {} }),
          update("s", pointer, value),
          update("s", pointer, null),
        ]);
        expect(state.surfaces.s?.dataModel).toEqual({ bag: {} });
      }),
      { seed: 20261106, numRuns: 200 },
    );
  });

  test("the reducer never mutates its input and never throws", () => {
    const message = fc.oneof(
      fc
        .record({ path: tokens, value: fc.oneof(leaf, fc.constant(null)) })
        .map(({ path, value }) => update("s", formatPointer(path), value)),
      fc.constant(create("s")),
      fc.constant<AgentMessage>({ version: "1.0", deleteSurface: { surfaceId: "s" } }),
    );
    fc.assert(
      fc.property(fc.array(message, { maxLength: 12 }), (messages) => {
        let state = EMPTY_RENDERER_STATE;
        for (const next of messages) {
          const frozen = structuredClone(state);
          const result = applyA2uiMessage(state, next);
          expect(state).toEqual(frozen);
          state = result.state;
        }
        expect(state.order.length).toBe(Object.keys(state.surfaces).length);
      }),
      { seed: 20261106, numRuns: 200 },
    );
  });
});
