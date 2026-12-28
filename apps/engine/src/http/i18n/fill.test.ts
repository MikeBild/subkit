import { expect, test } from "bun:test";
import { fill } from "./fill.ts";

test("fill inserts values literally, in one pass, and keeps unknown placeholders", () => {
  expect(fill("{a} and {b}", { a: "$$ $& $` $'", b: "{a}" })).toBe("$$ $& $` $' and {a}");
  expect(fill("{tool} on {target}", { tool: "{target}", target: "R$&D" })).toBe("{target} on R$&D");
  expect(fill("{known} {unknown}", { known: "x" })).toBe("x {unknown}");
});
