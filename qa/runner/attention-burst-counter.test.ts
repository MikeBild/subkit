import { expect, test } from "bun:test";

const { rows } = await import(
  new URL(
    "../exploratory/workspace-admin-sees-one-overview-refresh-per-event-burst/decide.mjs",
    import.meta.url,
  ).href
);

function observed(collected: number) {
  return {
    phases: { burst: { start: 0, end: 1000 }, stream: { start: 1000, end: 6000 } },
    events: [],
    fetches: [],
    before_count: collected,
    badge: Array.from({ length: 121 }, (_, i) => ({ t: i * 50, v: collected })),
    final: { badge: collected, list: collected ? ["Connector", "Collected"] : ["Connector"] },
    readback: {
      count: collected ? 2 : 1,
      names: collected ? ["Connector", "Collected"] : ["Connector"],
      items: [
        { reason: "needs_update", counts: { intake: 99 } },
        ...(collected ? [{ reason: "intake_collected", counts: { intake: collected } }] : []),
      ],
    },
  };
}

for (const count of [0, 1, 3]) {
  test(`bug #1353: connector bursts preserve the collected-only rail count ${count}`, () => {
    for (const [id, expected, actual] of rows(observed(count))) {
      if (/^AC-4 (F-1|R-1)/.test(id)) expect(actual).toEqual(expected);
    }
  });
}

test("bug #1353: complete list readback still rejects a missing connector", () => {
  const value = observed(1);
  value.final.list = ["Collected"];
  const [, expected, actual] = rows(value).find(([id]: [string]) => id.startsWith("AC-4 R-1"));
  expect(actual).not.toEqual(expected);
});

test("bug #1353: a total-attention rail count remains a failure", () => {
  const value = observed(1);
  value.final.badge = 2;
  const [, expected, actual] = rows(value).find(([id]: [string]) => id.startsWith("AC-4 R-1"));
  expect(actual).not.toEqual(expected);
});
