import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

for (const suite of [
  "setup-pair-policy",
  "cli-support",
  "audit-incident",
  "google-chat-setup",
  "recipes-stripe",
  "notifications",
  "recipes-linear",
  "recipes-hubspot",
]) {
  test(`${suite} supplies its synthetic provider only to the loopback Compose start`, () => {
    const launcher = readFileSync(
      new URL(`../exploratory/${suite}/run.sh`, import.meta.url),
      "utf8",
    );
    const starts = launcher.split("\n").filter((line) => /"\$\{compose\[@\]\}" up /.test(line));
    expect(starts).toHaveLength(1);
    expect(launcher).toContain("node qa/smoke.mjs bootstrap cockpit");
    expect(launcher).toContain("export BIND_ADDRESS=127.0.0.1");
    expect(launcher.match(/SUBKIT_ALLOW_MOCK/g)).toHaveLength(1);
    const probe = [
      'compose=(bash -c \'printf "%s %s\\n" "$SUBKIT_ALLOW_MOCK" "$1"\' fixture)',
      starts[0],
      'printf "%s" "$SUBKIT_ALLOW_MOCK"',
    ].join("\n");
    expect(
      execFileSync("bash", ["-ec", probe], {
        env: { PATH: process.env.PATH, SUBKIT_ALLOW_MOCK: "0" },
        encoding: "utf8",
      }),
    ).toBe("1 up\n0");
  });
}
