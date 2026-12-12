import { describe, expect, test } from "bun:test";
import { en } from "../../../ui/src/i18n/en.ts";
import { SAMPLE_CARDS } from "../cards/samples.ts";
import { cardStateUpdate, cardToSurface } from "../cards/to-surface.ts";
import type { RendererError } from "../protocol/schema.ts";
import { createSurfaceStore } from "./surface-store.ts";

const form = SAMPLE_CARDS.form;

describe("createSurfaceStore", () => {
  test("replays the initial messages without notifying", () => {
    const store = createSurfaceStore([cardToSurface(form, en.catalog)]);
    expect(store.getSnapshot().surfaces[form.id]?.dataModel.state).toBe("open");
  });

  test("writes inputs immutably and notifies subscribers", () => {
    const store = createSurfaceStore([cardToSurface(form, en.catalog)]);
    const before = store.getSnapshot();
    let calls = 0;
    const stop = store.subscribe(() => {
      calls += 1;
    });
    store.write(form.id, "/inputs/email", "ops@example.com");
    expect(calls).toBe(1);
    expect(store.getSnapshot()).not.toBe(before);
    expect(store.getSnapshot().surfaces[form.id]?.dataModel).toMatchObject({
      inputs: { email: "ops@example.com" },
    });
    stop();
    store.write(form.id, "/inputs/email", "x@example.com");
    expect(calls).toBe(1);
  });

  test("ignores writes to unknown surfaces", () => {
    const store = createSurfaceStore();
    const before = store.getSnapshot();
    store.write("missing", "/a", 1);
    expect(store.getSnapshot()).toBe(before);
  });

  test("reports reducer errors instead of throwing", () => {
    const errors: RendererError[] = [];
    const store = createSurfaceStore([], { onError: (error) => errors.push(error) });
    for (const message of cardStateUpdate("missing", "superseded")) store.dispatch(message);
    expect(errors.map((error) => error.code)).toEqual(["SURFACE_NOT_FOUND"]);
  });
});
