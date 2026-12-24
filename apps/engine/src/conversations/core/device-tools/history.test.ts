import { describe, expect, test } from "bun:test";
import { deviceToolSpec } from "./catalog.ts";
import {
  attemptKey,
  type DeviceStepRecord,
  filledBy,
  handoverDeclined,
  isStuck,
  pageWasOpened,
  resolveRef,
  sameElement,
  stepRecord,
  uncertainSignatures,
} from "./history.ts";

function spec(name: string) {
  const found = deviceToolSpec(name);
  if (!found) throw new Error(name);
  return found;
}

const record = (over: Partial<DeviceStepRecord> = {}): DeviceStepRecord => ({
  tool: "browser_snapshot",
  device_id: "d",
  origin: "https://mail.example.com",
  snapshot_id: "s1",
  window_id: null,
  state_hash: null,
  app: null,
  refs: { e2: { role: "textbox", name: "An" } },
  filled: [],
  ...over,
});

const window = record({
  tool: "computer_snapshot",
  origin: null,
  snapshot_id: "1a",
  window_id: "w1",
  state_hash: "h1",
  app: "Mail",
  refs: { "@s1a:e3": { role: "button", name: "Send" } },
});

describe("refs resolve against the snapshot taken right before", () => {
  test("browser refs", () => {
    expect(resolveRef(spec("browser_fill"), { ref: "@e2", snapshot_id: "s1" }, [record()])).toEqual(
      {
        element: { role: "textbox", name: "An" },
        page_origin: "https://mail.example.com",
        app: null,
        window_id: null,
        state_hash: null,
        ref: "e2",
      },
    );
    expect(
      resolveRef(spec("browser_fill"), { ref: "e9", snapshot_id: "s1" }, [record()]),
    ).toMatchObject({
      error_code: "unknown_ref",
    });
    expect(resolveRef(spec("browser_fill"), { snapshot_id: "s1" }, [record()])).toMatchObject({
      error_code: "unknown_ref",
    });
    expect(
      resolveRef(spec("browser_fill"), { ref: "e2", snapshot_id: "s1" }, [record({ refs: null })]),
    ).toMatchObject({
      error_code: "unknown_ref",
    });
    expect(
      resolveRef(spec("browser_fill"), { ref: "e2", snapshot_id: "s0" }, [record()]),
    ).toMatchObject({
      error_code: "other_snapshot",
    });
    expect(
      resolveRef(spec("browser_press"), { action: "click", ref: "e2", snapshot_id: "s1" }, [
        record({ tool: "browser_fill", snapshot_id: null }),
        record(),
      ]),
    ).toMatchObject({ error_code: "snapshot_used" });
    expect(
      resolveRef(spec("browser_press"), { action: "click", ref: "e2", snapshot_id: "s1" }, []),
    ).toMatchObject({
      error_code: "no_snapshot",
    });
    expect(
      resolveRef(spec("browser_extract"), { ref: "e2", snapshot_id: "s1" }, [record()]),
    ).toMatchObject({
      ref: "e2",
    });
  });

  test("the page an action returned counts as the latest snapshot", () => {
    const output = {
      snapshot: { snapshot: '- button "Filter" [ref=e7]' },
      step: { origin: "https://a.example" },
    };
    const acted = stepRecord(
      { tool: "browser_press", device_id: "d", filled: [] },
      output,
      "call-2",
    );
    expect(acted).toMatchObject({ snapshot_id: "call-2", refs: { e7: { name: "Filter" } } });
    expect(
      resolveRef(spec("browser_press"), { action: "click", ref: "e7", snapshot_id: "call-2" }, [
        record({ tool: "browser_extract", snapshot_id: null }),
        acted,
        record(),
      ]),
    ).toMatchObject({ ref: "e7" });
    for (const [tool, result] of [
      ["browser_press", { step: output.step }],
      ["browser_sign_in", output],
    ] as const)
      expect(
        stepRecord({ tool, device_id: "d", filled: [] }, result, "call-3").snapshot_id,
      ).toBeNull();
  });

  test("three equal steps without an effect are stuck, anything else is not", () => {
    const press = spec("browser_press");
    const element = { role: "button", name: "More", href: null };
    const key = attemptKey(press, { action: "click", ref: "e1" }, element);
    const stalled = record({ tool: "browser_press", attempt: key ?? "", stalled: true });
    expect(isStuck([stalled, record(), stalled, stalled], key)).toBe(true);
    expect(isStuck([stalled, stalled], key)).toBe(false);
    const handed = record({ tool: "browser_handover", snapshot_id: null });
    expect(isStuck([handed, stalled, stalled, stalled], key)).toBe(false);
    expect(isStuck([stalled, stalled, stalled, handed], key)).toBe(true);
    expect(isStuck([stalled, { ...stalled, stalled: false }, stalled], key)).toBe(false);
    expect(isStuck([stalled, { ...stalled, attempt: "other" }, stalled], key)).toBe(false);
    expect(isStuck([stalled, stalled, stalled], null)).toBe(false);
    expect(attemptKey(spec("browser_snapshot"), {}, null)).toBeNull();
    expect(attemptKey(press, { action: "click", ref: "e9" }, element)).toBe(key);
    expect(attemptKey(press, { action: "click", ref: "e1", key: "Escape" }, element)).toBe(key);
  });

  test("browser actions without a ref only take the page origin", () => {
    const steps = [record({ tool: "browser_open", origin: "https://a.example.com" })];
    for (const [name, input] of [
      ["browser_press", { action: "key", key: "Tab" }],
      ["browser_press", { action: "scroll", direction: "down" }],
      ["browser_extract", {}],
      ["browser_open", { url: "https://b.example.com" }],
    ] as const) {
      expect(resolveRef(spec(name), input, steps)).toEqual({
        element: null,
        page_origin: "https://a.example.com",
        app: null,
        window_id: null,
        state_hash: null,
        ref: null,
      });
    }
    expect(resolveRef(spec("browser_open"), {}, [])).toMatchObject({ page_origin: null });
    expect(resolveRef(spec("browser_wait"), { for: "load", ref: "e2" }, steps)).toMatchObject({
      element: null,
      ref: null,
    });
  });

  test("computer refs carry the window and its state", () => {
    expect(resolveRef(spec("computer_press"), { ref: "@s1a:e3" }, [window])).toEqual({
      element: { role: "button", name: "Send" },
      page_origin: null,
      app: "Mail",
      window_id: "w1",
      state_hash: "h1",
      ref: "@s1a:e3",
    });
    expect(
      resolveRef(spec("computer_press"), { ref: "@s1a:e3" }, [
        record({ ...window, state_hash: null }),
      ]),
    ).toMatchObject({
      state_hash: null,
    });
    expect(resolveRef(spec("computer_press"), { ref: "@s1a:e9" }, [window])).toMatchObject({
      error_code: "unknown_ref",
    });
    expect(resolveRef(spec("computer_press"), { ref: "@s2b:e3" }, [window])).toMatchObject({
      error_code: "other_snapshot",
    });
    expect(resolveRef(spec("computer_press"), {}, [window])).toMatchObject({
      error_code: "other_snapshot",
    });
    expect(
      resolveRef(spec("computer_press"), { ref: "@s1a:e3" }, [{ ...window, refs: null }]),
    ).toMatchObject({
      error_code: "unknown_ref",
    });
    expect(
      resolveRef(spec("computer_press"), { ref: "@s1a:e3" }, [
        record({ ...window, tool: "computer_press", snapshot_id: null }),
      ]),
    ).toMatchObject({ error_code: "snapshot_used" });
  });

  test("a key goes to the window of the latest snapshot", () => {
    expect(resolveRef(spec("computer_key"), { window_id: "w1", keys: "cmd+s" }, [window])).toEqual({
      element: null,
      page_origin: null,
      app: "Mail",
      window_id: "w1",
      state_hash: "h1",
      ref: null,
    });
    expect(
      resolveRef(spec("computer_key"), { window_id: "w1" }, [{ ...window, state_hash: null }]),
    ).toMatchObject({
      state_hash: null,
    });
    expect(resolveRef(spec("computer_key"), { window_id: "w2" }, [window])).toMatchObject({
      error_code: "other_snapshot",
    });
    expect(resolveRef(spec("computer_key"), { window_id: "w1" }, [])).toMatchObject({
      error_code: "no_snapshot",
    });
    expect(
      resolveRef(spec("computer_key"), { window_id: "w1" }, [
        { ...window, tool: "computer_type", snapshot_id: null },
      ]),
    ).toMatchObject({
      error_code: "snapshot_used",
    });
  });

  test("computer and file reads need no snapshot", () => {
    expect(resolveRef(spec("computer_apps"), {}, [window])).toMatchObject({
      element: null,
      app: "Mail",
      window_id: "w1",
    });
    expect(resolveRef(spec("files_list"), { path: "/a/b" }, [])).toMatchObject({ element: null });
  });
});

describe("values the job filled in", () => {
  test("only filling tools fill, named after the field", () => {
    const field = { role: "textbox", name: "An" };
    expect(filledBy(spec("browser_fill"), { text: "a@b.de" }, field)).toEqual([
      { field: "An", value: "a@b.de" },
    ]);
    expect(filledBy(spec("browser_fill"), { values: ["1", 2, ""] }, null)).toEqual([
      { field: null, value: "1" },
      { field: null, value: "2" },
    ]);
    expect(filledBy(spec("browser_fill"), { text: "" }, field)).toEqual([]);
    expect(filledBy(spec("browser_fill"), {}, field)).toEqual([]);
    expect(filledBy(spec("computer_set_value"), { value: "7" }, field)).toEqual([
      { field: "An", value: "7" },
    ]);
    expect(filledBy(spec("computer_select"), { option: "B" }, field)).toEqual([
      { field: "An", value: "B" },
    ]);
    expect(filledBy(spec("computer_type"), { text: "hi" }, field)).toEqual([
      { field: "An", value: "hi" },
    ]);
    expect(filledBy(spec("browser_press"), { text: "x" }, field)).toEqual([]);
  });
});

describe("what a dispatched step leaves behind", () => {
  const base = { device_id: "d", filled: [{ field: "An", value: "a@b.de" }] };

  test("an action keeps its origin and fills", () => {
    expect(
      stepRecord(
        { ...base, tool: "browser_fill" },
        { step: { origin: "https://a.example.com" } },
        "c",
      ),
    ).toEqual({
      tool: "browser_fill",
      device_id: "d",
      origin: "https://a.example.com",
      snapshot_id: null,
      window_id: null,
      state_hash: null,
      app: null,
      refs: null,
      filled: base.filled,
    });
    expect(stepRecord({ ...base, tool: "browser_fill" }, null, "c").origin).toBeNull();
    expect(stepRecord({ ...base, tool: "browser_fill" }, { step: "x" }, "c").origin).toBeNull();
    expect(stepRecord({ ...base, tool: "browser_fill" }, { step: null }, "c").origin).toBeNull();
    expect(stepRecord({ ...base, tool: "browser_fill" }, "x", "c").origin).toBeNull();
  });

  test("a browser snapshot is named by its call", () => {
    expect(
      stepRecord(
        { ...base, tool: "browser_snapshot" },
        {
          snapshot: { snapshot: '- button "Senden" [ref=e3]' },
          step: { origin: "https://a.example.com" },
        },
        "call-7",
      ),
    ).toMatchObject({
      snapshot_id: "call-7",
      origin: "https://a.example.com",
      refs: { e3: { role: "button", name: "Senden" } },
    });
  });

  test("a window snapshot keeps its id, window, state and app", () => {
    expect(
      stepRecord(
        { ...base, tool: "computer_snapshot" },
        {
          snapshot_id: "1a",
          window: { id: "w1" },
          state_hash: "h",
          app: "Mail",
          tree: { role: "button", name: "Send", ref: "@s1a:e3" },
        },
        "c",
      ),
    ).toMatchObject({
      snapshot_id: "1a",
      window_id: "w1",
      state_hash: "h",
      app: "Mail",
      refs: { "@s1a:e3": { role: "button", name: "Send" } },
    });
    expect(
      stepRecord(
        { ...base, tool: "computer_press" },
        { snapshot_id: "1a", window: { id: "w1" }, delivery: "delivered" },
        "c",
      ),
    ).toMatchObject({ snapshot_id: null, window_id: null });
    expect(
      stepRecord(
        { ...base, tool: "computer_press" },
        {
          delivery: "delivered",
          after: {
            snapshot_id: "2b",
            window: { id: "w1" },
            tree: { role: "button", name: "Next", ref: "@s2b:e1" },
          },
        },
        "c",
      ),
    ).toMatchObject({ snapshot_id: "2b", refs: { "@s2b:e1": { name: "Next" } } });
    expect(stepRecord({ ...base, tool: "computer_snapshot" }, {}, "c")).toMatchObject({
      snapshot_id: null,
      refs: null,
    });
  });

  test("the same element means the same role and name", () => {
    expect(
      sameElement({ role: "button", name: "Kaufen" }, { role: "button", name: "Kaufen" }),
    ).toBe(true);
    expect(sameElement({ role: "button", name: "Kaufen" }, { role: "link", name: "Kaufen" })).toBe(
      false,
    );
    expect(sameElement({ role: "button", name: "Kaufen" }, { role: "button", name: "Abo" })).toBe(
      false,
    );
    expect(
      sameElement(
        { role: "link", name: "Offer", href: "/offer" },
        { role: "link", name: "Offer", href: "/pay" },
      ),
    ).toBe(false);
    expect(sameElement(null, { role: "button", name: "Kaufen" })).toBe(false);
    expect(sameElement({ role: "button", name: "Kaufen" }, undefined)).toBe(false);
  });
});

describe("uncertain commits", () => {
  const press = { tool: "browser_press", device_id: "d1", filled: [] };

  test("a commit that ended uncertain keeps its signature", () => {
    const uncertain = stepRecord({ ...press, step_signature: "sig-a" }, null, "call-1", true);
    const clean = stepRecord({ ...press, step_signature: "sig-b" }, null, "call-2");
    const read = stepRecord({ tool: "browser_snapshot", device_id: "d1", filled: [] }, null, "c3");
    expect(uncertain).toMatchObject({ signature: "sig-a", uncertain: true });
    expect(read.signature).toBeUndefined();
    expect([...uncertainSignatures([uncertain, clean, read])]).toEqual(["sig-a"]);
  });
});

describe("what a handover needs to know", () => {
  const site = "https://shop.example.com";
  const skipped = record({ tool: "browser_handover", origin: site, declined: true });

  test("a skipped step counts for the same tool and website only", () => {
    expect(handoverDeclined([record(), skipped], "browser_handover", site)).toBe(true);
    expect(handoverDeclined([skipped], "computer_handover", site)).toBe(false);
    expect(handoverDeclined([skipped], "browser_handover", "https://other.example.com")).toBe(
      false,
    );
    const done = record({ tool: "browser_handover", origin: site });
    expect(handoverDeclined([done], "browser_handover", site)).toBe(false);
  });

  test("a page was opened once a step names its website", () => {
    expect(pageWasOpened([])).toBe(false);
    expect(pageWasOpened([record({ origin: null })])).toBe(false);
    expect(pageWasOpened([record({ origin: null }), record()])).toBe(true);
  });
});
