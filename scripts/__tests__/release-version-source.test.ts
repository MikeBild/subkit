import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveVersion } from "../stage-cli-binaries.ts";

const root = join(import.meta.dir, "../..");
const packageVersion = (
  JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    version: string;
  }
).version;

test("CLI staging follows the root package version instead of runtime configuration", async () => {
  const previous = process.env.ENGINE_VERSION;
  process.env.ENGINE_VERSION = "0.0.0-stale";
  try {
    expect(await resolveVersion()).toBe(packageVersion);
  } finally {
    if (previous === undefined) delete process.env.ENGINE_VERSION;
    else process.env.ENGINE_VERSION = previous;
  }
});

test("CLI staging preserves an explicit release version", async () => {
  expect(await resolveVersion("99.99.99-test")).toBe("99.99.99-test");
});
