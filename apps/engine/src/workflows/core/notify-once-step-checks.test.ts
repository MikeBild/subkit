import { expect, test } from "bun:test";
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
