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
