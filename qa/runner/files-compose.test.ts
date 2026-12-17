import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("files lifecycle opts only the isolated Compose start into the mock provider", () => {
  const script = fileURLToPath(new URL("./files_compose.py", import.meta.url));
  const result = spawnSync("python3", ["-B", script], { encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0);
});
