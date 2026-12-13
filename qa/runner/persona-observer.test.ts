import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";

const source = readFileSync(new URL("../personas/journeys.mjs", import.meta.url), "utf8");
const start = source.indexOf("      at('read-result');", source.indexOf("  async observer()"));
const end = source.indexOf("      prove(", start);
assert.ok(start > 0 && end > start);
const readResult = runInThisContext(
  `(async ({ at, session, base, run, http, assert }) => { ${source.slice(start, end)} })`,
);

// Replay the shipped journey against independent observations of the current UI.
async function replay(
  overrides: Record<string, unknown> = {},
  authorityId: string | null = "authority-1",
) {
  const observed = {
    badge: "Done",
    state: "done",
    visible: true,
    heading: "Persona local notice",
    body: "Result\nObject · 1 field\nView\nRaw\nCopy\nReceipt\npersona-notice-1",
    workflow_id: "workflow-1",
    status: "succeeded",
    execution_authority_id: "authority-1",
    ...overrides,
  };
  function locator(kind: string) {
    return {
      filter: () => locator(kind),
      first: () => locator(kind),
      locator: () => locator("badge"),
      getByRole: () => locator("heading"),
      waitFor: async () => {
        if (kind === "badge") assert.ok(observed.visible && observed.badge !== null);
      },
      getAttribute: async () => observed.state,
      innerText: async () => observed[kind as keyof typeof observed],
    };
  }
  await readResult({
    at: () => {},
    base: "http://fixture",
    assert,
    run: { executionId: "run-1", workflowId: "workflow-1", authorityId },
    http: async () => observed,
    session: {
      page: {
        goto: async () => {},
        getByTestId: (id: string) =>
          locator(id === "run-detail-done" ? "body" : id === "run-detail-meta" ? "meta" : "page"),
      },
    },
  });
}

test("bug #1389: observer accepts the Done header and synthetic result without success prose", async () => {
  await replay();
});

for (const [name, observations] of Object.entries({
  "missing badge": { badge: null },
  "hidden badge": { visible: false },
  "wrong badge state": { state: "failed" },
  "wrong badge label": { badge: "Failed" },
  "another workflow heading": { heading: "Other workflow" },
  "another result": { body: "Success: persona-notice-2" },
  "another API workflow": { workflow_id: "workflow-2" },
  "failed API status": { status: "failed" },
  "another authority": { execution_authority_id: "authority-2" },
})) {
  test(`observer rejects ${name} even when the body contains success wording`, async () => {
    await expect(replay({ body: "Success\npersona-notice-1", ...observations })).rejects.toThrow();
  });
}

test("observer accepts the standalone summary fixture", async () => {
  await replay({ heading: "Persona result summary", body: "Result\n1" }, null);
});
