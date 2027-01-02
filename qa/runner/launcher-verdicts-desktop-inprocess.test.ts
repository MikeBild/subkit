import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  isolateSource,
  planDatabase,
  stopReason,
  teardownReceipt,
} from "../desktop-engine-inprocess/core.ts";
import { teardownClean } from "./core/teardown.ts";

const compose = readFileSync(join(resolve(import.meta.dir, "../.."), "docker-compose.yml"), "utf8");
const HEAD = "a".repeat(40);

test("a given PostgreSQL is used; without one the release's image runs in a container", () => {
  expect(planDatabase("postgres://given", compose, true)).toEqual({
    kind: "external",
    url: "postgres://given",
  });
  const plan = planDatabase(undefined, compose, true);
  expect(plan.kind).toBe("container");
  expect(plan.kind === "container" && compose.includes(`image: ${plan.image}`)).toBe(true);
});

test("neither PostgreSQL nor Docker names what is missing", () => {
  expect(planDatabase(undefined, compose, false)).toMatchObject({
    kind: "missing",
    reason: expect.stringContaining("Docker is not available"),
  });
  expect(planDatabase(undefined, "services: {}", true).kind).toBe("missing");
});

test("a checkout without dependencies runs in a worktree of the same commit", () => {
  expect(isolateSource({ kind: "checkout" }, HEAD, false)).toEqual({
    kind: "worktree",
    commit: HEAD,
  });
  expect(isolateSource({ kind: "checkout" }, HEAD, true)).toEqual({ kind: "checkout" });
  const release = { kind: "worktree", commit: "b".repeat(40) } as const;
  expect(isolateSource(release, HEAD, false)).toEqual(release);
});

test("a stopped step is reported with its own error and no credentials", () => {
  const printed = "bun test v1\n\nerror: no server at postgres://a:secret@127.0.0.1:1/x\n 0 pass\n";
  expect(stopReason("The harness", 1, printed)).toBe(
    "The harness exited 1: error: no server at postgres://<credentials>@127.0.0.1:1/x",
  );
  expect(stopReason("bun install", "SIGKILL", "")).toBe("bun install exited SIGKILL: no output");
});

test("the runner accepts the teardown only when nothing is left", () => {
  const clean = { databases: [], worktree: null };
  const gone = { removeExit: 0, remaining: 0 };
  expect(teardownClean(teardownReceipt(clean))).toBe(true);
  expect(teardownClean(teardownReceipt({ ...clean, container: gone }))).toBe(true);
  expect(teardownClean(teardownReceipt({ ...clean, databases: ["left"] }))).toBe(false);
  expect(teardownClean(teardownReceipt({ ...clean, worktree: "/left", container: gone }))).toBe(
    false,
  );
  for (const container of [
    { removeExit: 1, remaining: 0 },
    { removeExit: 0, remaining: 1 },
  ])
    expect(teardownClean(teardownReceipt({ ...clean, container }))).toBe(false);
});
