import { afterAll, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  DELIVERY_TESTS,
  manifestsPinning,
  requiredTests,
  scansRepository,
} from "../lib/affected-selection.ts";

const REPO = resolve(import.meta.dir, "../..");
const work = mkdtempSync(join(tmpdir(), "affected-selection-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const PATTERN_IMPORTS = "apps/cockpit/src/app/pattern-imports.test.ts";
const NATIVE_EXACT = "apps/engine/scripts/__tests__/native-exact-ignored-mutants.test.ts";
const HASH = "a".repeat(64);

const objects = join(work, "objects");
mkdirSync(objects);
const gitEnv = {
  ...process.env,
  GIT_OBJECT_DIRECTORY: objects,
  GIT_ALTERNATE_OBJECT_DIRECTORIES: resolve(
    REPO,
    execFileSync("git", ["rev-parse", "--git-path", "objects"], {
      cwd: REPO,
      encoding: "utf8",
    }).trim(),
  ),
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

// Commits that change exactly these paths, kept outside the repository's own object store,
// so the script sees a real range in shallow clones too.
function rangeChanging(paths: readonly string[]): string {
  const env = { ...gitEnv, GIT_INDEX_FILE: join(work, `index-${Bun.randomUUIDv7()}`) };
  const git = (args: string[], input?: string) =>
    execFileSync("git", args, { cwd: REPO, env, input, encoding: "utf8" }).trim();
  const blob = git(["hash-object", "-w", "--stdin"], "changed\n");
  const base = git(["commit-tree", "HEAD^{tree}", "-m", "base"]);
  git(["read-tree", "HEAD"]);
  for (const path of paths) {
    expect(existsSync(join(REPO, path))).toBe(true);
    git(["update-index", "--cacheinfo", `100644,${blob},${path}`]);
  }
  return `${base}..${git(["commit-tree", git(["write-tree"]), "-p", base, "-m", "change"])}`;
}

function script(...args: string[]) {
  const result = spawnSync("bun", ["scripts/affected-tests.ts", ...args], {
    cwd: REPO,
    env: { ...gitEnv, SKIP_DOCKER: "1" },
    encoding: "utf8",
  });
  return { status: result.status, stderr: result.stderr, tests: result.stdout.trim().split("\n") };
}

test("bug #1787: a wide change like 6d0e40e4c selects the repository scans and delivery tests", () => {
  const result = script(
    "--list",
    "--depth",
    "2",
    "--direct-from",
    "50",
    rangeChanging([
      "apps/cockpit/src/features/workflows/ui/final-run-card.tsx",
      "apps/engine/src/config/schema.ts",
      "apps/engine/src/conversations/types.ts",
    ]),
  );
  expect(result.status).toBe(0);
  expect(result.stderr).toContain("WIDE ");
  expect(result.tests).toContain(PATTERN_IMPORTS);
  for (const file of DELIVERY_TESTS) expect(result.tests).toContain(file);
}, 60_000);

test("bug #1787: a change like 44c779df8 selects the test that pins the hash of classify.ts", () => {
  const result = script(
    "--list",
    "--depth",
    "2",
    "--direct-from",
    "800",
    rangeChanging(["apps/engine/src/execution/core/classify.ts"]),
  );
  expect(result.status).toBe(0);
  expect(result.tests).toContain(NATIVE_EXACT);
}, 60_000);

test("every test pr-check added by scanning the repository is selected, also without any change", () => {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim();
  const scans = execFileSync(
    "git",
    [
      "grep",
      "-lE",
      "readdirSync|globSync|new Glob|readdir\\(",
      "HEAD",
      "--",
      "*.test.ts",
      "*.test.tsx",
    ],
    { cwd: REPO, encoding: "utf8" },
  )
    .trim()
    .split("\n")
    .map((line) => line.replace(/^HEAD:/, ""))
    .filter((file) => existsSync(join(REPO, file)) && !file.endsWith(".docker.test.ts"));
  const result = script("--list", "--depth", "3", `${head}..${head}`);
  expect(result.status).toBe(0);
  expect(scans.some((file) => file.startsWith("qa/"))).toBe(true);
  expect(scans.filter((file) => !result.tests.includes(file))).toEqual([]);
  expect(result.tests).toEqual([...new Set(result.tests)].sort());
}, 60_000);

test("the delivery tests exist and the script lists them for pr-check", () => {
  expect(DELIVERY_TESTS).toEqual([
    "apps/engine/src/http/routes/cockpit-events.test.ts",
    "apps/engine/src/notifications/cockpit-push-attention.test.ts",
  ]);
  for (const file of DELIVERY_TESTS) expect(existsSync(join(REPO, file))).toBe(true);
  expect(script("--list-delivery")).toEqual({
    status: 0,
    stderr: "",
    tests: [...DELIVERY_TESTS],
  });
});

test("a test scans the repository when it enumerates files", () => {
  for (const text of [
    "readdirSync(SRC)",
    "globSync('**/*.ts')",
    "new Glob('*.ts')",
    "await readdir(dir)",
  ])
    expect(scansRepository(text)).toBe(true);
  expect(scansRepository('readFileSync("src/a.ts")')).toBe(false);
});

test("a manifest pins a changed file by its repository path or its path next to the manifest", () => {
  const manifests = [
    {
      path: "a/pins.json",
      text: JSON.stringify({ items: [{ file: "src/a.ts", source_sha256: HASH }] }),
    },
    {
      path: "b/pins.json",
      text: JSON.stringify([{ files: [{ path: "notice.md", sha256: HASH }] }]),
    },
    { path: "c/pins.json", text: JSON.stringify({ "logo.webp": { sha256: HASH } }) },
    { path: "d/names.json", text: JSON.stringify({ hash: HASH, items: [{ file: "src/a.ts" }] }) },
  ];
  expect(manifestsPinning(["src/a.ts"], manifests)).toEqual(["a/pins.json"]);
  expect(manifestsPinning(["b/notice.md"], manifests)).toEqual(["b/pins.json"]);
  expect(manifestsPinning(["c/logo.webp"], manifests)).toEqual(["c/pins.json"]);
  expect(manifestsPinning(["src/b.ts"], manifests)).toEqual([]);
});

test("a manifest that is not valid JSON pins nothing", () => {
  expect(
    manifestsPinning(["src/a.ts"], [{ path: "a.json", text: `{"src/a.ts": "${HASH}",` }]),
  ).toEqual([]);
});

test("only the tests that read a pinning manifest join the scans and delivery tests", () => {
  const texts: Record<string, string> = {
    "x/reads.test.ts": 'readFileSync(join(repo, "a/pins.json"))',
    "x/scans.test.ts": "readdirSync(root)",
    "x/other.test.ts": 'readFileSync(join(repo, "b/pins.json"))',
  };
  const input = {
    testFiles: Object.keys(texts),
    testText: (test: string) => texts[test] ?? "",
    manifests: [
      { path: "a/pins.json", text: JSON.stringify([{ file: "src/a.ts", source_sha256: HASH }]) },
      { path: "b/pins.json", text: JSON.stringify([{ file: "src/b.ts", source_sha256: HASH }]) },
    ],
  };
  expect(requiredTests({ ...input, changed: ["src/a.ts"] })).toEqual(
    [...DELIVERY_TESTS, "x/reads.test.ts", "x/scans.test.ts"].sort(),
  );
  expect(requiredTests({ ...input, changed: [] })).toEqual(
    [...DELIVERY_TESTS, "x/scans.test.ts"].sort(),
  );
});
