import { expect, test } from "bun:test";

for (const [version, actual, expected] of [
  ["14.11.4", "14.11.4", 0],
  ["14.11.4", "14.11.3", 1],
] as const) {
  test(`signed main CLI version gate: ${actual} against ${version}`, async () => {
    const child = Bun.spawn(["bash", "qa/lib/cli-subject-version.sh", actual!], {
      env: {
        ...process.env,
        QA_RELEASE: JSON.stringify({
          version,
          tag: "v14.11.4-main.344a2a8654d9",
          product_commit: "a".repeat(40),
        }),
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await child.exited).toBe(expected);
  });
}

test("bug #1645: the signed CLI version gate refuses a tag that contradicts the version", async () => {
  for (const tag of ["v14.11.5", "v14.11.5-main.344a2a8654d9"]) {
    const child = Bun.spawn(["bash", "qa/lib/cli-subject-version.sh", "14.11.4"], {
      env: { ...process.env, QA_RELEASE: JSON.stringify({ version: "14.11.4", tag }) },
      stdout: "ignore",
      stderr: "ignore",
    });
    expect(await child.exited).not.toBe(0);
  }
});
