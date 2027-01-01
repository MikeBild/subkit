import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DELIVERY_TESTS } from "../lib/affected-selection.ts";

const workflow = readFileSync(
  join(import.meta.dir, "../../.github/workflows/pr-check.yml"),
  "utf8",
);
const select = "Select this shard of the affected tests";
const coverage = "Coverage floor of the changed source files";

function run(
  step: string,
  fixture: string,
  shard = "2",
  file = step === select ? "affected.txt" : "arguments",
) {
  const block = workflow
    .split(`- name: ${step}\n`)[1]!
    .split("      - name:")[0]!
    .split("run: |\n")[1]!;
  const cwd = mkdtempSync(join(tmpdir(), "pr-select-"));
  try {
    const result = Bun.spawnSync(["bash", "-e", "-c", `${fixture}\n${block}`], {
      cwd,
      env: { ...process.env, BASE_REV: "base", SHARD: shard },
    });
    const output = join(cwd, file);
    return {
      exit: result.exitCode,
      lines: existsSync(output) ? readFileSync(output, "utf8").trim().split("\n") : [],
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const script = (list: string, delivery = "echo z.test.ts") =>
  `bun() {
  [ "$1" = scripts/affected-tests.ts ] || return 99
  case "$*" in
    *--list-delivery) ${delivery} ;;
    *"--list --depth 3 base...HEAD") ${list} ;;
    *) return 98 ;;
  esac
}
git() { return 97; }`;

test("a failed selection cannot publish a partial selection", () => {
  const result = run(select, script("echo partial.test.ts; return 23"));
  expect(result.exit).toBe(23);
  expect(result.lines).toEqual([]);
});

test("a failed delivery list stops selection", () => {
  const result = run(select, script("echo a.test.ts", "echo partial.test.ts; return 24"));
  expect(result.exit).toBe(24);
  expect(result.lines).toEqual([]);
});

test("the script alone decides the selection, without a second rule in the workflow", () => {
  const result = run(
    select,
    script("echo b.docker.test.ts; echo a.test.tsx; echo helper.ts; echo a.test.tsx"),
  );
  expect(result.exit).toBe(0);
  expect(result.lines).toEqual(["a.test.tsx", "b.docker.test.ts"]);
  expect(workflow).not.toContain("git grep");
  for (const file of DELIVERY_TESTS) expect(workflow).not.toContain(file);
});

test("bug #1787: the eight shards together run every selected test once", () => {
  const names = Array.from({ length: 19 }, (_, i) => `t${String(i).padStart(2, "0")}.test.ts`);
  const shards = Array.from({ length: 8 }, (_, i) =>
    run(select, script(`printf '%s\\n' ${names.join(" ")}`), String(i + 1), "shard.txt"),
  );
  for (const shard of shards) expect(shard.exit).toBe(0);
  expect(shards[0]!.lines).toEqual(["t07.test.ts", "t15.test.ts"]);
  expect(shards.flatMap((shard) => shard.lines).sort()).toEqual(names);
});

const record = 'bun() { echo "$*" > arguments; }\n';
test("a failed diff cannot skip or narrow coverage", () => {
  const result = run(coverage, `${record}git() { echo apps/one.ts; return 128; }`);
  expect(result.exit).toBe(128);
  expect(result.lines).toEqual([]);
});

test("coverage omits tests and accepts an empty source list", () => {
  expect(run(coverage, `${record}git() { echo apps/one.test.ts; }`)).toEqual({
    exit: 0,
    lines: [],
  });
  expect(run(coverage, `${record}git() { echo apps/one.test.ts; echo packages/two.ts; }`)).toEqual({
    exit: 0,
    lines: ["apps/engine/scripts/check-coverage-floor.ts --changed-files packages/two.ts"],
  });
});
