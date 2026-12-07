import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(
  new URL("../exploratory/cockpit-guide-copy-and-version/journey.mjs", import.meta.url),
  "utf8",
);
const start = source.indexOf("  await goal('cockpit-guide-release-stamp-matches-engine-version'");
const end = source.indexOf("\n  });", start) + "\n  });".length;
assert.ok(start >= 0 && end > start);
const shippedGoal = source.slice(start, end);

async function checkStamp(engine: unknown, displayed: string, tag: string, subject?: string) {
  const row: { actual?: unknown } = {};
  const stamp = {
    waitFor: async () => {},
    innerText: async () => `Applies to SubKit ${displayed}\nEngine index\n(opens in a new tab)`,
    screenshot: async () => {},
  };
  await runInNewContext(`(async () => { ${shippedGoal} })()`, {
    assert,
    docs: "http://127.0.0.1/docs/",
    out: "/fixture",
    page: { goto: async () => ({}), getByTestId: () => stamp },
    browserResponse: async () => {},
    ok: async () => ({ version: engine }),
    readFileSync: () => JSON.stringify({ tag, version: tag.replace(/^v/, ""), subject }),
    goal: async (_id: string, _expected: string, check: (row: object) => Promise<void>) =>
      check(row),
  });
  return row;
}

test("bug #1022: a matching footer passes with a synthetic main artifact tag", async () => {
  await checkStamp("14.9.1", "14.9.1", "v14.9.1-main.da7c6f208efc", "main");
});

test("stable and prerelease descriptors match their full displayed version", async () => {
  await checkStamp("14.9.1", "14.9.1", "v14.9.1");
  await checkStamp("14.9.1-rc.2", "14.9.1-rc.2", "v14.9.1-rc.2");
});

for (const tag of ["v14.9.1", "v14.9.1-main.6c5381c40f9c"]) {
  for (const displayed of ["14.9.10", "14.9.1-rc.2", "14.9.0", ""]) {
    test(`bug #1022: rejects footer ${displayed || "missing"} with artifact ${tag}`, async () => {
      await expect(checkStamp("14.9.1", displayed, tag, "main")).rejects.toThrow();
    });
  }
}

test("missing descriptor version cannot pass as a displayed version", async () => {
  await expect(checkStamp(undefined, "undefined", "v14.9.1")).rejects.toThrow();
  await expect(checkStamp("", "", "v14.9.1")).rejects.toThrow();
});

for (const tag of [
  "v14.9.2",
  "v14.9.1-rc.2",
  "v14.9.2-main.6c5381c40f9c",
  "v14.9.1-main.invalid",
]) {
  test(`bug #1022: rejects descriptor mismatch with artifact ${tag} even when the footer agrees`, async () => {
    await expect(checkStamp("14.9.1", "14.9.1", tag, "main")).rejects.toThrow();
  });
}

for (const subject of ["release", undefined]) {
  test(`bug #1151: ${subject ?? "unmarked release"} rejects a shortened main-shaped release version`, async () => {
    await expect(
      checkStamp("14.9.1", "14.9.1", "v14.9.1-main.6c5381c40f9c", subject),
    ).rejects.toThrow();
  });

  test(`bug #1151: ${subject ?? "unmarked release"} accepts the full main-shaped release version`, async () => {
    await checkStamp(
      "14.9.1-main.6c5381c40f9c",
      "14.9.1-main.6c5381c40f9c",
      "v14.9.1-main.6c5381c40f9c",
      subject,
    );
  });

  test(`bug #1151: ${subject ?? "unmarked release"} rejects a shortened footer with the full descriptor`, async () => {
    await expect(
      checkStamp("14.9.1-main.6c5381c40f9c", "14.9.1", "v14.9.1-main.6c5381c40f9c", subject),
    ).rejects.toThrow();
  });
}
