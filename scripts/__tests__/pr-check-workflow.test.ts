import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DELIVERY_TESTS } from "../lib/affected-selection.ts";

const workflow = readFileSync(
  join(import.meta.dir, "../../.github/workflows/pr-check.yml"),
  "utf8",
);
const affected = workflow.slice(workflow.indexOf("\n  affected:"));

test("affected shards install Chromium for local sign-in, startup recovery and Rules link tests", () => {
  expect(affected).toContain("local-(passkey|password-browser)");
  const pattern = affected.match(/grep -Eq '([^']+)' shard\.txt/)?.[1];
  expect(pattern).toBeDefined();
  for (const file of [
    "apps/engine/src/http/startup-recovery.test.ts",
    "apps/engine/src/mcp/tests/connector-egress-links.int.test.ts",
  ]) {
    expect(spawnSync("grep", ["-Eq", pattern!], { input: file }).status).toBe(0);
  }
});

test("the changed source coverage floor includes renamed files", () => {
  const selection = affected.match(/changed=\$\(git diff[^\n]+/)?.[0];
  expect(selection).toBeDefined();
  const statuses = selection?.match(/--diff-filter=([A-Z]+)/)?.[1];
  expect(statuses).toContain("A");
  expect(statuses).toContain("M");
  expect(statuses).toContain("R");
});

test("affected runners install expect before executing PTY tests", () => {
  const install = affected.indexOf("sudo apt-get install -y expect");
  expect(install).toBeGreaterThan(-1);
  expect(install).toBeLessThan(affected.indexOf("bun scripts/test-files-isolated.ts"));
});

test("the base comparison builds the CLI before executing the same PTY tests", () => {
  const setup = affected.slice(
    affected.indexOf("(cd ../base && bun install"),
    affected.indexOf("new=0"),
  );
  expect(setup).toContain("bun run build assets");
  expect(setup).toContain("bun run build subkit --skip-deps");
});

test("a new first-attempt failure fails the PR even when the retry passes", () => {
  const root = mkdtempSync(join(tmpdir(), "subkit-pr-first-failure-"));
  const head = join(root, "head");
  const base = join(root, "base");
  const runnerTemp = join(root, "runner-temp");
  const file = "apps/engine/src/http/routes/cockpit-events.test.ts";
  try {
    mkdirSync(head);
    mkdirSync(runnerTemp);
    mkdirSync(join(base, "apps/desktop"), { recursive: true });
    writeFileSync(join(head, "shard.txt"), `${file}\n`);
    writeFileSync(join(head, "delivery-tests.txt"), `${file}\n`);
    writeFileSync(join(root, "git"), '#!/bin/sh\nprintf "%s\\n" "$*" >> git-commands\n', {
      mode: 0o755,
    });
    writeFileSync(
      join(root, "bun"),
      [
        "#!/bin/sh",
        'if [ "$1" != scripts/test-files-isolated.ts ]; then exit 0; fi',
        'if [ -e attempted ]; then echo "retry passed"; exit 0; fi',
        "touch attempted",
        'echo "first-line evidence"',
        'i=0; while [ "$i" -lt 60 ]; do echo "more evidence"; i=$((i+1)); done',
        "exit 1",
      ].join("\n"),
      { mode: 0o755 },
    );
    const script = affected
      .split("Run the shard and compare failures with the base commit")[1]!
      .split("        run: |\n")[1]!
      .split("      - name:")[0]!
      .replace(/^ {10}/gm, "");
    const result = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
      cwd: head,
      env: {
        ...process.env,
        PATH: `${root}:${process.env.PATH}`,
        BASE_REV: workflow.match(/^ {2}BASE_REV: (.+)$/m)?.[1],
        RUNNER_TEMP: runnerTemp,
      },
      encoding: "utf8",
    });
    expect(readFileSync(join(head, "git-commands"), "utf8")).toContain(
      "worktree add -q --detach ../base HEAD^1",
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("unstable (failed first, passed on retry)");
    expect(readFileSync(join(runnerTemp, "shard-logs", file, "first.log"), "utf8")).toContain(
      "first-line evidence",
    );
    expect(readFileSync(join(runnerTemp, "shard-logs", file, "retry.log"), "utf8")).toContain(
      "retry passed",
    );
    expect(affected).toMatch(/path: \$\{\{ runner\.temp \}\}\/shard-logs\/\*\*\/\*\.log/);
    expect(affected).toContain(
      "bun scripts/affected-tests.ts --list-delivery > delivery-tests.txt",
    );
    expect(DELIVERY_TESTS).toContain(
      "apps/engine/src/notifications/cockpit-push-attention.test.ts",
    );
    expect(DELIVERY_TESTS).toContain(file);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Docker test files never run while browser tests share the runner network", () => {
  const root = mkdtempSync(join(tmpdir(), "subkit-pr-docker-apart-"));
  const head = join(root, "head");
  const runnerTemp = join(root, "runner-temp");
  const events = join(root, "events.log");
  const files = [
    "apps/engine/src/http/routes/cockpit-events.test.ts",
    "tests/docker/bootstrap.docker.test.ts",
    "tests/docker/surface-crud.docker.test.ts",
    "tests/e2e/invited-first-run.e2e.test.ts",
  ];
  try {
    mkdirSync(head);
    mkdirSync(runnerTemp);
    writeFileSync(join(head, "shard.txt"), `${files.join("\n")}\n`);
    writeFileSync(
      join(root, "bun"),
      [
        "#!/bin/sh",
        'if [ "$1" != scripts/test-files-isolated.ts ]; then exit 0; fi',
        `echo "start $2" >> "${events}"`,
        "sleep 0.3",
        `echo "end $2" >> "${events}"`,
        "exit 0",
      ].join("\n"),
      { mode: 0o755 },
    );
    const script = affected
      .split("Run the shard and compare failures with the base commit")[1]!
      .split("        run: |\n")[1]!
      .split("      - name:")[0]!
      .replace(/^ {10}/gm, "");
    const result = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
      cwd: head,
      env: { ...process.env, PATH: `${root}:${process.env.PATH}`, RUNNER_TEMP: runnerTemp },
      encoding: "utf8",
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("all shard tests passed");
    const log = readFileSync(events, "utf8").trim().split("\n");
    expect(log).toHaveLength(files.length * 2);
    const firstDockerStart = log.findIndex((line) => /^start .*\.docker\.test\.ts$/.test(line));
    const lastOtherEnd = log.findLastIndex(
      (line) => line.startsWith("end ") && !line.endsWith(".docker.test.ts"),
    );
    expect(firstDockerStart).toBeGreaterThan(lastOtherEnd);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("PR browser setup retries installation only and fails after three attempts", () => {
  const { jobs } = Bun.YAML.parse(workflow) as {
    jobs: Record<string, { steps: { name?: string; run?: string }[] }>;
  };
  const root = join(import.meta.dir, "../..");
  const dir = mkdtempSync(join(tmpdir(), "chromium-install-"));
  try {
    writeFileSync(
      join(dir, "bunx"),
      `#!/bin/bash
[[ "$*" == "--no-install playwright install --with-deps chromium" ]] || exit 99
echo install >> "$TRACE"
[[ $(grep -c install "$TRACE") -ge $SUCCEED_ON ]] || exit 42
`,
      { mode: 0o700 },
    );
    writeFileSync(join(dir, "sleep"), '#!/bin/bash\necho sleep >> "$TRACE"\n', { mode: 0o700 });
    const trace = join(dir, "trace");
    for (const job of ["ui", "affected"]) {
      const command = jobs[job]?.steps.find((s) => s.name?.startsWith("Install Chromium"))?.run;
      expect(command).toBeDefined();
      for (const [success, expected, code] of [
        [1, "install", 0],
        [2, "install sleep install", 0],
        [3, "install sleep install sleep install", 0],
        [4, "install sleep install sleep install", 42],
        [0, "", 0],
      ] as const) {
        if (success === 0 && job !== "affected") continue;
        writeFileSync(trace, "");
        writeFileSync(join(dir, "shard.txt"), success === 0 ? "" : "tests/e2e/example.test.ts\n");
        const result = spawnSync("bash", ["-ec", command!], {
          cwd: dir,
          env: {
            PATH: `${dir}:${process.env.PATH}`,
            TRACE: trace,
            SUCCEED_ON: String(success),
            GITHUB_WORKSPACE: root,
          },
        });
        expect(result.status).toBe(code);
        expect(readFileSync(trace, "utf8").trim().split("\n").join(" ")).toBe(expected);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
