import { afterAll, beforeAll, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = new URL("../../", import.meta.url).pathname;
const suites = [
  "qa14475",
  "qa14484",
  "qa14489",
  "qa14505",
  "qa14510",
  "qa14511",
  "qa14516",
  "qa14516-web-watcher",
  "qa14517",
  "qa14525",
];
// The fixture's python3 stops every launcher at the release lookup, the step after the readiness checks.
const PAST_READINESS = 91;

let dir: string;
let checkout: string;
let browser: string;

const playwrightModule = () => join(checkout, "qa/node_modules/playwright/index.mjs");

// Playwright as `npm ci --prefix qa` leaves it; its own browser path is `executable`.
async function installPlaywright(executable: string) {
  const target = dirname(playwrightModule());
  await mkdir(target, { recursive: true });
  const chromium = `{ executablePath: () => ${JSON.stringify(executable)} }`;
  await writeFile(
    join(target, "package.json"),
    JSON.stringify({
      name: "playwright",
      exports: { ".": { import: "./index.mjs", require: "./index.js" } },
    }),
  );
  await writeFile(join(target, "index.mjs"), `export const chromium = ${chromium};\n`);
  await writeFile(join(target, "index.js"), `exports.chromium = ${chromium};\n`);
}

// Starts the real local.sh; only Docker and the release tooling are replaced.
async function launch(suite: string, bindings: Record<string, string>) {
  const evidence = await mkdtemp(join(dir, "evidence-"));
  const reservation = join(evidence, "reservation.json");
  await writeFile(reservation, JSON.stringify({ selectedCases: ["first", "second"] }));
  const env: Record<string, string | undefined> = {
    ...process.env,
    PATH: `${join(dir, "bin")}:${process.env.PATH}`,
    // No Playwright outside the checkout may answer for it: neither from the home directory nor from a
    // global installation (factory containers link one at /node_modules, above every checkout).
    HOME: dir,
    NODE_OPTIONS: `--require=${join(dir, "only-checkout.cjs")}`,
    QA_RUNTIME_PARENT: dir,
  };
  for (const key of [
    "NODE_PATH",
    "QA_CHROMIUM_EXECUTABLE",
    "QA_PLAYWRIGHT_MODULE",
    "QA_EXTERNAL_DATABASE_URL",
    "QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT",
    "QA_DATABASE_MODE",
    "QA_OBJECT_STORAGE_MODE",
  ])
    delete env[key];
  const child = Bun.spawn(
    ["bash", join(checkout, "qa/cockpit", suite, "local.sh"), evidence, reservation],
    { cwd: checkout, env: { ...env, ...bindings }, stdout: "pipe", stderr: "pipe" },
  );
  const [status, stderr] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
    new Response(child.stdout).text(),
  ]);
  const receipt = await readFile(join(evidence, "result.json"), "utf8").catch(() => null);
  return { status, stderr, receipt: receipt ? JSON.parse(receipt) : null };
}

function expectBlocked(result: Awaited<ReturnType<typeof launch>>, ...causes: string[]) {
  expect(result.status, result.stderr).toBe(77);
  expect(result.receipt.status).toBe("blocked");
  expect(result.receipt.attempts.map((attempt: { id: string }) => attempt.id)).toEqual([
    "first",
    "second",
  ]);
  for (const attempt of result.receipt.attempts) {
    expect(attempt.status).toBe("blocked");
    expect(attempt.reason).toStartWith("Chromium is unavailable: ");
    for (const cause of causes) expect(attempt.reason).toContain(cause);
  }
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "qa-chromium-readiness-"));
  checkout = join(dir, "repo");
  browser = join(dir, "chromium");
  const bin = join(dir, "bin");
  await mkdir(bin);
  for (const path of [
    ...suites.map((suite) => `qa/cockpit/${suite}`),
    "qa/mcp/qa14473",
    "qa/desktop/oidc-server-fixture",
    "qa/lib",
    "qa/release.py",
    "qa/release-pin.sh",
    "qa/release-public-key.pem",
    "qa/provider-suites/compose-teardown.sh",
  ]) {
    await mkdir(dirname(join(checkout, path)), { recursive: true });
    await cp(join(root, path), join(checkout, path), { recursive: true });
  }
  await writeFile(join(checkout, ".gitignore"), "qa/node_modules/\n");
  const init = Bun.spawnSync(
    [
      "bash",
      "-c",
      "git init -q && git add . && git -c user.name=Test -c user.email=test@example.test -c core.hooksPath=/dev/null commit -qm fixture",
    ],
    { cwd: checkout },
  );
  expect(init.exitCode, init.stderr.toString()).toBe(0);
  await writeFile(browser, "#!/bin/bash\n", { mode: 0o755 });
  await writeFile(
    join(dir, "only-checkout.cjs"),
    `const { registerHooks } = require("node:module");
const { pathToFileURL } = require("node:url");
const inside = pathToFileURL(${JSON.stringify(checkout)}).href + "/";
registerHooks({
  resolve(specifier, context, next) {
    const found = next(specifier, context);
    if (!found.url.startsWith("file:") || found.url.startsWith(inside)) return found;
    throw Object.assign(new Error("Cannot find package '" + specifier + "'"), { code: "ERR_MODULE_NOT_FOUND" });
  },
});
`,
  );
  await writeFile(join(bin, "docker"), "#!/bin/bash\n", { mode: 0o755 });
  await writeFile(
    join(bin, "python3"),
    `#!/bin/bash
case "$1" in
  */release_pin.py) echo 'export QA_PIN_TAG=fixture QA_PIN_COMMIT=fixture QA_PIN_ENGINE_IMAGE=fixture' ;;
  *) exit ${PAST_READINESS} ;;
esac
`,
    { mode: 0o755 },
  );
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

for (const suite of suites) {
  test(`bug #1785: ${suite} finds the workflow's browser with Playwright only in qa/node_modules`, async () => {
    // The workflow's executable decides, not the path this Playwright would choose itself.
    await installPlaywright(join(dir, "not-installed"));
    const result = await launch(suite, {
      QA_CHROMIUM_EXECUTABLE: browser,
      QA_PLAYWRIGHT_MODULE: playwrightModule(),
    });
    expect(result.receipt).toBeNull();
    expect(result.status, result.stderr).toBe(PAST_READINESS);
  });

  test(`bug #1785: ${suite} blocks and names the browser that is missing`, async () => {
    await installPlaywright(browser);
    const missing = join(dir, "missing-chromium");
    const result = await launch(suite, {
      QA_CHROMIUM_EXECUTABLE: missing,
      QA_PLAYWRIGHT_MODULE: playwrightModule(),
    });
    expectBlocked(result, "QA_CHROMIUM_EXECUTABLE", missing);
  });
}

test("bug #1785: without bindings the check uses the browser of qa/node_modules", async () => {
  await installPlaywright(browser);
  const result = await launch("qa14510", {});
  expect(result.receipt).toBeNull();
  expect(result.status, result.stderr).toBe(PAST_READINESS);
});

test("bug #1785: a Playwright without its downloaded browser blocks and names the path", async () => {
  const missing = join(dir, "not-installed");
  await installPlaywright(missing);
  expectBlocked(await launch("qa14510", {}), missing);
});

test("bug #1785: a browser that is not executable blocks and names the reason", async () => {
  await installPlaywright(browser);
  const plain = join(dir, "plain-file");
  await writeFile(plain, "", { mode: 0o644 });
  // The mode also refuses root, which X_OK grants only when an execute bit is set.
  expectBlocked(await launch("qa14510", { QA_CHROMIUM_EXECUTABLE: plain }), plain, "EACCES");
});

test("bug #1785: a checkout without any Playwright blocks, because the harness could not start the browser", async () => {
  await rm(join(checkout, "qa/node_modules"), { recursive: true, force: true });
  expectBlocked(
    await launch("qa14510", { QA_CHROMIUM_EXECUTABLE: browser }),
    "Playwright",
    "npm ci --prefix qa",
  );
  expectBlocked(
    await launch("qa14510", {
      QA_CHROMIUM_EXECUTABLE: browser,
      QA_PLAYWRIGHT_MODULE: playwrightModule(),
    }),
    "QA_PLAYWRIGHT_MODULE",
    playwrightModule(),
  );
});

test("bug #1785: every blocked or stopped launcher removes its runtime folder", async () => {
  expect((await readdir(dir)).filter((name) => name.startsWith("journey-runtime."))).toEqual([]);
});
