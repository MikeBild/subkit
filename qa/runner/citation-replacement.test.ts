import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";

// Execute the actual journey callback with controlled HTTP readbacks. An
// order-sensitive assertion must fail these fixtures; membership defects must not pass.
const source = readFileSync(
  new URL("../exploratory/clipper-desktop-http-proposal-revision-b/journey.mjs", import.meta.url),
  "utf8",
);
const start = source.indexOf("  await goal('clipper-http-proposal-replaces-unselected-citation'");
const end = source.indexOf("  await goal(", start + 1);
assert.ok(start >= 0 && end > start);
const journey = source.slice(start, end);
const a = "00000000-0000-4000-8000-000000000003";
const b = "00000000-0000-4000-8000-000000000001";
const c = "00000000-0000-4000-8000-000000000002";

async function replay(old: string[], next: string[], status = 200) {
  const clips = [a, b, c];
  const proposal = (ids: string[]) => ({
    id: "proposal",
    revision: { items: ids.map((id) => ({ id })) },
  });
  await runInThisContext(
    `(async ({ assert, guide, proposalDoc, goal, clip, draft, revise, getProposal }) => { ${journey} })`,
  )({
    assert,
    guide: "guide",
    proposalDoc: "proposal",
    goal: async (
      _id: string,
      _contract: string,
      _expected: string,
      check: (row: object) => Promise<void>,
    ) => check({}),
    clip: async () => ({ id: clips.shift() }),
    draft: async () => proposal(old),
    revise: async () => ({ status }),
    getProposal: async () => proposal(next),
  });
}

for (const [label, old, next] of [
  ["initial readback reordered", [b, a], [c, b]],
  ["revised readback reordered", [a, b], [b, c]],
  ["both UUID ordered", [b, a], [b, c]],
  ["request ordered", [a, b], [c, b]],
] as const) {
  test(`bug #1018: citation replacement accepts ${label}`, async () => {
    await replay([...old], [...next]);
  });
}

for (const [label, old, next, status] of [
  ["old citation retained", [a, b], [a, b], 200],
  ["sibling missing", [a, b], [c], 200],
  ["replacement missing", [a, b], [b], 200],
  ["duplicate sibling", [a, b], [c, b, b], 200],
  ["unexpected citation", [a, b], [c, b, "other"], 200],
  ["initial citation missing", [a], [c, b], 200],
  ["initial citation duplicated", [a, a, b], [c, b], 200],
  ["failed revision", [a, b], [c, b], 409],
] as const) {
  test(`citation replacement rejects ${label}`, async () => {
    await expect(replay([...old], [...next], status)).rejects.toThrow();
  });
}
