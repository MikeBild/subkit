import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const made: string[] = [];
afterEach(() => {
  for (const path of made.splice(0)) rmSync(path, { recursive: true, force: true });
});

function receipt(
  addActivates: boolean,
  announcement: string,
  { brokenUse = false, brokenAdd = false } = {},
) {
  const runtime = mkdtempSync(join(tmpdir(), "cli-profile-"));
  made.push(runtime);
  mkdirSync(join(runtime, "evidence"));
  const cli = join(runtime, "cli");
  writeFileSync(
    cli,
    `#!/bin/sh
state="$HOME/active"
case "$2" in
  add) if [ "${addActivates}" = true ] || [ ! -s "$state" ]; then printf %s "$4" > "$state"; fi
    echo "${announcement}"
    [ "${brokenAdd}" = false ] || exit 1 ;;
  use) [ "${brokenUse}" = true ] || printf %s "$3" > "$state" ;;
  show) printf '%s (active)\\n' "$(cat "$state")" ;;
esac
`,
    { mode: 0o755 },
  );
  const run = spawnSync(
    "python3",
    ["qa/cli/profile-local-receipt.py", cli, join(runtime, "evidence")],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        QA_RUNTIME: runtime,
        QA_RELEASE_TAG: "v1.0.0",
      },
    },
  );
  expect(run.stderr).toBe("");
  return JSON.parse(readFileSync(join(runtime, "evidence/spec-results.json"), "utf8")).cases[0];
}

const ACTIVE = "Profile synthetic-b is now active";

const PENDING = "Use 'subkit profile use synthetic-b' to activate";

test("a switched and announced selection passes", () => {
  const added = receipt(true, ACTIVE);
  expect(added.status).toBe("passed");
  expect(added.steps[0].actual).toMatchObject({
    after_add: "synthetic-b",
    announced_as_active: true,
    explicit_use_switches: true,
  });
});

test("a kept selection passes unless the CLI announces the new profile as active", () => {
  expect(receipt(false, PENDING).status).toBe("passed");
  expect(receipt(false, ACTIVE).status).toBe("failed");
});

test("a silent or misannounced switch fails", () => {
  expect(receipt(true, "Profile saved").status).toBe("failed");
  expect(receipt(true, PENDING).status).toBe("failed");
});

test("an explicit use that does not switch back fails", () => {
  const broken = receipt(true, ACTIVE, { brokenUse: true });
  expect(broken.status).toBe("failed");
  expect(broken.steps[0].actual.explicit_use_switches).toBe(false);
});

test("a failed setup stays inconclusive and names the step", () => {
  const broken = receipt(true, ACTIVE, { brokenAdd: true });
  expect(broken.status).toBe("inconclusive");
  expect(broken.steps[0].actual.stopped_at).toContain("add synthetic-a");
});
