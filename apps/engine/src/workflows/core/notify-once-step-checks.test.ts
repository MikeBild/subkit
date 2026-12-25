import { describe, expect, test } from "bun:test";
import { type StepDef, StepSchema } from "../types.ts";
import {
  NOTIFY_ONCE_STATE_PREFIX,
  notifyOnceStepValidationErrors,
  reservedStateKeyErrors,
} from "./notify-once-step-checks.ts";
import { validateWorkflowDef } from "./validator.ts";

const fetch = { id: "fetch", kind: "request", method: "GET", url: "https://feed.example/rss" };
const send = {
  id: "send",
  kind: "request",
  method: "POST",
  url: "https://mail.example/send",
  body: { items: "${scope.fresh.data.items}" },
};
const fresh = { id: "fresh", kind: "notify_once", items_from: "fetch.data", commit_after: "send" };

function errorsOf(steps: unknown[]) {
  const result = validateWorkflowDef({ name: "watch", steps });
  return result.ok ? [] : result.errors;
}

test("a notify_once step between the list and the send saves", () => {
  expect(errorsOf([fetch, fresh, send])).toEqual([]);
});

test("items_from must name an earlier step", () => {
  expect(errorsOf([fetch, { ...fresh, items_from: "later.data" }, send])).toContainEqual({
    path: "steps.fresh.items_from",
    message: expect.stringContaining('unknown step "later"'),
  });
  expect(errorsOf([fetch, { ...fresh, items_from: "fresh.data" }, send])).toEqual([
    {
      path: "steps.fresh.items_from",
      message: "`fresh.data` must name an earlier step's list, such as `score.data`.",
    },
  ]);
});

test("commit_after must name a later step that sends once", () => {
  expect(errorsOf([fetch, { ...fresh, commit_after: "missing" }, send])).toContainEqual({
    path: "steps.fresh.commit_after",
    message: expect.stringContaining('unknown step "missing"'),
  });
  expect(errorsOf([fetch, send, { ...fresh, commit_after: "send" }])).toContainEqual({
    path: "steps.fresh.commit_after",
    message: expect.stringContaining("after this step"),
  });
  expect(
    errorsOf([fetch, fresh, { ...send, for_each: "${scope.fresh.data.items}" }]),
  ).toContainEqual({
    path: "steps.fresh.commit_after",
    message: expect.stringContaining("for_each"),
  });
});

test("notify_once itself does not loop", () => {
  expect(errorsOf([fetch, { ...fresh, for_each: "${scope.fetch.data}" }, send])).toContainEqual({
    path: "steps.fresh.for_each",
    message: expect.stringContaining("notify_once"),
  });
});

test("workflow state keys of notify_once are reserved", () => {
  expect(
    errorsOf([
      { ...fetch, state_write: { key: "$notify_once:fresh", value_path: "data" } },
      fresh,
      send,
    ]),
  ).toContainEqual({
    path: "steps.fetch.state_write.key",
    message: expect.stringContaining("reserved"),
  });
});

describe("bug #1701: notify_once step checks, directly", () => {
  type NotifyOnce = Extract<StepDef, { kind: "notify_once" }>;
  const parse = (raw: unknown): StepDef => StepSchema.parse(raw);
  const check = (steps: unknown[], id = "fresh", allowForwardRefs = false) => {
    const defs = steps.map(parse);
    const order = new Map(defs.map((step, index) => [step.id, index]));
    const own = defs.find((step) => step.id === id) as NotifyOnce;
    return notifyOnceStepValidationErrors(own, defs, order, allowForwardRefs);
  };

  test("a list before it and a single send after it pass", () => {
    expect(check([fetch, fresh, send])).toEqual([]);
  });

  test("commit_after naming another notify_once step is refused", () => {
    const second = { ...fresh, id: "again", items_from: "fresh.data", commit_after: "send" };
    expect(check([fetch, fresh, second, send])).toEqual([]);
    expect(check([fetch, { ...fresh, commit_after: "again" }, second, send])).toEqual([
      {
        path: "steps.fresh.commit_after",
        message: 'commit_after names notify_once step "again"; name the step that sends the items.',
      },
    ]);
  });

  test("items_from pointing at workflow state or a later step is refused", () => {
    expect(check([fetch, { ...fresh, items_from: "$state.list" }, send])).toEqual([
      {
        path: "steps.fresh.items_from",
        message: "`$state.list` must name an earlier step's list, such as `score.data`.",
      },
    ]);
    expect(check([fetch, { ...fresh, items_from: "send.data" }, send])).toEqual([
      {
        path: "steps.fresh.items_from",
        message: "`send.data` must name an earlier step's list, such as `score.data`.",
      },
    ]);
  });

  test("unknown steps suggest the closest name, and forward references are allowed when asked", () => {
    const misspelt = [fetch, { ...fresh, items_from: "fetc.data", commit_after: "sned" }, send];
    expect(check(misspelt)).toEqual([
      {
        path: "steps.fresh.items_from",
        message:
          '`fetc.data` references unknown step "fetc" — did you mean: fetch. Point items_from at an earlier step\'s list.',
      },
      {
        path: "steps.fresh.commit_after",
        message:
          'commit_after references unknown step "sned" — did you mean: send. Name the later step that sends the new items.',
      },
    ]);
    expect(check(misspelt, "fresh", true)).toEqual([]);
  });

  test("a step that loops is told to filter the whole list, and commit_after stops at the first fault", () => {
    expect(
      check([fetch, { ...fresh, for_each: "${scope.fetch.data}", commit_after: "fetch" }, send]),
    ).toEqual([
      {
        path: "steps.fresh.for_each",
        message:
          "a notify_once step filters the whole list at once; remove for_each and point items_from at the list.",
      },
      {
        path: "steps.fresh.commit_after",
        message:
          'commit_after must name the step that sends the new items, after this step; "fetch" comes before it.',
      },
    ]);
  });

  test("a send step with for_each is refused as commit_after", () => {
    expect(check([fetch, fresh, { ...send, for_each: "${scope.fresh.data.items}" }])).toEqual([
      {
        path: "steps.fresh.commit_after",
        message: expect.stringContaining('commit_after step "send" uses for_each'),
      },
    ]);
  });

  test("only request steps are checked for reserved state keys, on read and write", () => {
    const reserved = `${NOTIFY_ONCE_STATE_PREFIX}fresh`;
    expect(
      reservedStateKeyErrors(
        parse({
          ...fetch,
          state_read: { key: reserved, into_var: "seen" },
          state_write: { key: reserved, value_path: "data" },
        }),
      ),
    ).toEqual([
      {
        path: "steps.fetch.state_read.key",
        message:
          "state keys starting with `$notify_once:` are reserved for notify_once; choose another key.",
      },
      {
        path: "steps.fetch.state_write.key",
        message:
          "state keys starting with `$notify_once:` are reserved for notify_once; choose another key.",
      },
    ]);
    expect(
      reservedStateKeyErrors(
        parse({ ...fetch, state_write: { key: "cursor", value_path: "data" } }),
      ),
    ).toEqual([]);
    expect(reservedStateKeyErrors(parse(fetch))).toEqual([]);
    expect(reservedStateKeyErrors(parse(fresh))).toEqual([]);
  });
});
