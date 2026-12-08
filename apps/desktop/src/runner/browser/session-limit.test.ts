import { describe, expect, test } from "bun:test";
import { createSessionLimit } from "./session-limit.ts";

describe("browser session limit", () => {
  test("with one session allowed, a new partition closes the open one first", async () => {
    const closed: string[] = [];
    const limit = createSessionLimit(1, async (partition) => {
      closed.push(partition);
    });
    await limit.open("p1");
    await limit.open("p1");
    expect(closed).toEqual([]);
    await limit.open("p2");
    expect(closed).toEqual(["p1"]);
    limit.closed("p2");
    await limit.open("p3");
    expect(closed).toEqual(["p1"]);
  });

  test("a failed close still frees the slot", async () => {
    const limit = createSessionLimit(1, async () => {
      throw new Error("gone");
    });
    await limit.open("p1");
    await expect(limit.open("p2")).resolves.toBeUndefined();
  });

  test("without a limit, sessions stay open side by side", async () => {
    const closed: string[] = [];
    const limit = createSessionLimit(undefined, async (partition) => {
      closed.push(partition);
    });
    await limit.open("p1");
    await limit.open("p2");
    await limit.open("p3");
    expect(closed).toEqual([]);
  });
});
