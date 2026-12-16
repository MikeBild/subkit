import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("release resolver checks a complete signed desktop publication", () => {
  const script = fileURLToPath(new URL("./release_publication.py", import.meta.url));
  expect(execFileSync("python3", ["-B", script], { encoding: "utf8" }).trim()).toBe("ok");
});
