import { expect, test } from "bun:test";
import { HANDOVER_COMMAND_KINDS, isHandover } from "./handover.ts";

test("only a handover waits for the person", () => {
  expect(HANDOVER_COMMAND_KINDS.map(isHandover)).toEqual([true, true]);
  expect(["browser.open", "computer.click", "files.list", ""].map(isHandover)).toEqual([
    false,
    false,
    false,
    false,
  ]);
});
