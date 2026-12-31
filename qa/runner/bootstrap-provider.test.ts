import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mockBootstraps, mockStarts, type Tree } from "./mock-launchers.ts";

const root = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const repository: Tree = {
  files: execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "qa"], {
    cwd: root,
    encoding: "utf8",
  })
    .trim()
    .split("\n"),
  read,
};
const starts = mockStarts(repository);

const optIns = (env: string[]) => env.filter((line) => line.startsWith("SUBKIT_ALLOW_MOCK="));

/** Runs a launcher command with printenv in place of the engine: no Docker, no network. */
function environmentOf(script: string, ...args: string[]): string[] {
  const output = execFileSync("bash", ["-ec", script, "fixture", ...args], {
    env: { PATH: process.env.PATH, binary: "printenv", SUBKIT_ALLOW_MOCK: "ambient" },
    encoding: "utf8",
  });
  return output.trim().split("\n");
}

test("bug #1784: every launcher whose journey bootstraps with the mock opts its engine in", () => {
  const missing = starts.filter((start) => !start.optsIn).map((start) => start.launcher);
  expect([...new Set(missing)]).toEqual([]);
});

test("the discovery sees every way a launcher starts its engine", () => {
  const launchers = starts.map((start) => start.launcher);
  for (const launcher of [
    "qa/schedule-calendar/run.sh", // clean environment, LLM_PROVIDER=mock
    "qa/exploratory/chat-consent/run.sh", // clean environment, provider only in the journey
    "qa/exploratory/connectors/run.sh", // Compose with an override file
    "qa/linux.sh", // Compose, bootstrap through the smoke script
    "qa/cli/ui27/local.sh", // shared launcher library
    "qa/task-budget/run.sh", // shared launcher with a choice by suite
    "qa/scheduler-recovery/journey.mjs", // journey that spawns its engine itself
    "qa/desktop/oidc-server-fixture/run.sh", // bootstrap sent by a shell helper
    "qa/desktop/bundled-server-oidc-fixture.sh", // NODE_ENV from a variable
  ])
    expect(launchers).toContain(launcher);
  // This journey bootstraps without a model.
  expect(launchers).not.toContain("qa/personas/run.sh");
});

test("bug #1784: both engine modes of the desktop OIDC launcher opt in", () => {
  const modes = starts
    .filter((start) => start.launcher === "qa/desktop/oidc-server-fixture/run.sh")
    .map(({ command, optsIn }) => ({ docker: command.includes("docker run"), optsIn }));
  expect(modes).toEqual([
    { docker: false, optsIn: true },
    { docker: true, optsIn: true },
  ]);
});

const clean = starts.filter(
  ({ command }) => /\benv -i\b/.test(command) && !command.includes("[@]"),
);
test.each(clean.map((start) => [start.launcher, start.command] as const))(
  "%s hands the opt-in to its isolated production engine",
  (_, command) => {
    const engine = command
      .slice(command.indexOf("env -i"))
      .replace(/\s+\d?[<>].*$/, "")
      .replace(/\S+$/, "printenv");
    const env = environmentOf(engine);
    expect(env).toContain("NODE_ENV=production");
    expect(env).toContain("ENGINE_LISTEN_HOST=127.0.0.1");
    expect(optIns(env)).toEqual(["SUBKIT_ALLOW_MOCK=1"]);
  },
);

const shared = read("qa/task-budget/run.sh");
const suites = [...shared.matchAll(/^ {2}([\w-]+)\) journey=(\S+) ;;$/gm)].map(
  ([, suite = "", journey = ""]) => ({ suite, journey }),
);

/** The provider part of the shared launcher and its engine command, run for one suite. */
function sharedEnvironment(suite: string): string[] {
  const parts = [
    shared.match(/case "\$\{2:-round-budget\}" in[\s\S]*?\nesac/)?.[0],
    shared.match(/llm_provider=openai[\s\S]*?(?=\nprovider=)/)?.[0],
    shared.match(/env -i TZ=[\s\S]*?\s+"\$binary"(?= >)/)?.[0],
  ];
  if (parts.includes(undefined)) throw new Error("Missing shared launcher command");
  return environmentOf(parts.join("\n"), "output", suite);
}

/** Whether the journey, or the launcher's own branch for it, bootstraps with the mock. */
function sharedSuiteUsesMock(journey: string): boolean {
  const run = shared.slice(shared.indexOf("stage=journey"));
  const branch = run.split(/;;\n/).find((arm) => {
    const pattern = arm.match(/^ {2}(qa\/\S+)\)$/m)?.[1];
    return pattern?.split("|").includes(journey);
  });
  return (
    mockBootstraps(`${journey}\n${branch ?? ""}`, "qa/task-budget/run.sh", repository).length > 0
  );
}

test("the shared launcher lists the suites named in bug #1784 as mock suites", () => {
  const mock = suites.filter(({ journey }) => sharedSuiteUsesMock(journey));
  const names = mock.map(({ suite }) => suite);
  for (const suite of [
    "keyboard-cockpit",
    "categories",
    "cockpit-help",
    "conversation-workspace",
    "direct-skill-library",
    "solution-lifecycle",
    "workspace-preferences",
    "mcp-business",
    "source-pagination",
  ])
    expect(names).toContain(suite);
  for (const suite of ["round-budget", "approval-expiry", "feedback-offline"])
    expect(names).not.toContain(suite);
});

test.each(suites.map(({ suite, journey }) => [suite, journey] as const))(
  "shared launcher scopes synthetic bootstrap for %s",
  (suite, journey) => {
    const env = sharedEnvironment(suite);
    expect(env).toContain("NODE_ENV=production");
    expect(env).toContain("ENGINE_LISTEN_HOST=127.0.0.1");
    expect(env).toContain(
      ["knowledge-intake", "knowledge-search"].includes(suite)
        ? "LLM_PROVIDER=mock"
        : "LLM_PROVIDER=openai",
    );
    expect(optIns(env)).toEqual(sharedSuiteUsesMock(journey) ? ["SUBKIT_ALLOW_MOCK=1"] : []);
  },
);

const mockJourney = "await post({ llm_provider: 'mock', llm_api_key: 'mock' });";
const nativeEngine = 'env -i NODE_ENV=production \\\n  PORT="$port" "$binary" >engine.log &';

/** The opt-in verdict for each engine start of one synthetic suite. */
function verdicts(suite: Record<string, string>): boolean[] {
  const files = Object.fromEntries(
    Object.entries(suite).map(([name, text]) => [`qa/new-suite/${name}`, text]),
  );
  const tree: Tree = { files: Object.keys(files), read: (path) => files[path] ?? "" };
  return mockStarts(tree).map((start) => start.optsIn);
}

test("a new suite that bootstraps with the mock is found without the opt-in and passes with it", () => {
  const run = 'node "$root/qa/new-suite/journey.mjs"';
  const launch = (engine: string) => ({
    "run.sh": `${engine}\n${run}`,
    "journey.mjs": mockJourney,
  });
  for (const engine of [
    nativeEngine,
    `"\${compose[@]}" up -d --wait --wait-timeout 180`,
    `"\${compose[@]}" up -d --wait engine`,
  ]) {
    expect(verdicts(launch(engine))).toEqual([false]);
    // A comment is not an opt-in.
    expect(verdicts(launch(`# SUBKIT_ALLOW_MOCK=1\n${engine}`))).toEqual([false]);
  }
  expect(verdicts(launch("qa_launcher_start_engine"))).toEqual([false]);
  expect(verdicts(launch("qa_launcher_start_engine --allow-mock"))).toEqual([true]);
  expect(verdicts(launch(nativeEngine.replace("PORT", "SUBKIT_ALLOW_MOCK=1 PORT")))).toEqual([
    true,
  ]);
  expect(verdicts(launch(`SUBKIT_ALLOW_MOCK=1 "\${compose[@]}" up -d --wait`))).toEqual([true]);
});

test("a second engine start needs its own opt-in", () => {
  const optedIn = nativeEngine.replace("PORT", "SUBKIT_ALLOW_MOCK=1 PORT");
  const suite = {
    "run.sh": `${optedIn}\n${nativeEngine}\nnode "$here/journey.mjs"`,
    "journey.mjs": mockJourney,
  };
  expect(verdicts(suite)).toEqual([true, false]);
});

test("the mock bootstrap is found behind an import, a suite variable and a Python journey", () => {
  const imported = {
    "run.sh": `${nativeEngine}\nnode "$here/$suite.mjs"`,
    "cases.mjs": "import { setUp } from './setup.mjs';",
    "setup.mjs": mockJourney,
  };
  expect(verdicts(imported)).toEqual([false]);
  const python = {
    "run.sh": `${nativeEngine}\npython3 "$here/journey.py"`,
    "journey.py": 'post(llm_provider="mock")',
  };
  expect(verdicts(python)).toEqual([false]);
});

test("a mock bootstrap sent from shell text is found", () => {
  const post = (body: string) => `curl -s "$QA_BASE/v1/setup" -d ${body}`;
  const bodies = [
    `'{"token":"x","llm_provider":"mock","llm_api_key":"mock"}'`,
    String.raw`"{\"token\":\"$token\",\"llm_provider\":\"mock\"}"`,
    `"$(jq -nc --arg provider mock '{llm_provider:$provider}')"`,
    `@- <<JSON\n{\n  "llm_provider": "mock"\n}\nJSON`,
  ];
  for (const body of bodies) {
    expect(verdicts({ "run.sh": `${nativeEngine}\n${post(body)}` })).toEqual([false]);
    // The same request sent by a helper, and by a helper of that helper.
    const helpers = { "setup.sh": post(body), "steps.sh": 'bash "$here/setup.sh"' };
    for (const name of Object.keys(helpers))
      expect(verdicts({ "run.sh": `${nativeEngine}\nbash "$here/${name}"`, ...helpers })).toEqual([
        false,
      ]);
  }
  const other = post(`'{"llm_provider":"openai","llm_api_key":"mock"}'`);
  expect(verdicts({ "run.sh": `${nativeEngine}\n${other}` })).toEqual([]);
  expect(verdicts({ "run.sh": `${nativeEngine}\n# ${post(bodies[0] ?? "")}` })).toEqual([]);
});

test("a journey that a shell helper runs is found", () => {
  const suite = {
    "run.sh": `${nativeEngine}\nbash "$here/steps.sh"`,
    "steps.sh": 'node "$here/journey.mjs"',
    "journey.mjs": mockJourney,
  };
  expect(verdicts(suite)).toEqual([false]);
  // A helper that starts its own engine is a launcher itself and answers only for that engine.
  expect(verdicts({ ...suite, "steps.sh": `${nativeEngine}\n${suite["steps.sh"]}` })).toEqual([
    false,
  ]);
});

test("an engine started with docker run needs the opt-in inside the container", () => {
  const verdict = (engine: string) =>
    verdicts({ "run.sh": `${engine}\nnode "$here/journey.mjs"`, "journey.mjs": mockJourney });
  const container = (options: string, prefix = "") =>
    `cid="$(${prefix}docker run -d \\\n  ${options} -e MASTER_KEY="$key" "$SUBKIT_IMAGE")"`;
  expect(verdict(container("-e NODE_ENV=production"))).toEqual([false]);
  // The release image runs in production mode by default.
  expect(verdict(container("--network host"))).toEqual([false]);
  expect(verdict(container("--network host", "SUBKIT_ALLOW_MOCK=1 "))).toEqual([false]);
  expect(verdict(container("-e SUBKIT_ALLOW_MOCK=1"))).toEqual([true]);
  expect(verdict(container("-e NODE_ENV=development"))).toEqual([]);
  expect(verdict('docker run -d --name "$name-db" postgres:18')).toEqual([]);
});

test("a production mode that comes from a variable is found", () => {
  const suite = (mode: string) => ({
    "run.sh": `mode="\${QA_MODE:-${mode}}"\nNODE_ENV="$mode" \\\n  PORT="$port" "$binary" &\nnode "$here/journey.mjs"`,
    "journey.mjs": mockJourney,
  });
  expect(verdicts(suite("production"))).toEqual([false]);
  expect(verdicts(suite("development"))).toEqual([]);
});

test("a Compose override can carry the opt-in", () => {
  const suite = (environment: string) => ({
    "run.sh": `compose=(docker compose -f "$here/compose.yml")\n"\${compose[@]}" up -d\nnode "$here/journey.mjs"`,
    "compose.yml": `services:\n  engine:\n    environment:\n      ${environment}\n`,
    "journey.mjs": mockJourney,
  });
  expect(verdicts(suite('SUBKIT_ALLOW_MOCK: "1"'))).toEqual([true]);
  expect(verdicts(suite('HTTP_PROXY: ""'))).toEqual([false]);
});

test("a launcher whose journey does not use the mock needs no opt-in", () => {
  const suite = {
    "run.sh": `${nativeEngine}\n"\${compose[@]}" up -d --wait postgres object-store\nnode "$here/journey.mjs"`,
    "journey.mjs": "await post({ llm_provider: 'openai', llm_api_key: 'synthetic' });",
  };
  expect(verdicts(suite)).toEqual([]);
  expect(verdicts({ ...suite, "journey.mjs": mockJourney })).toEqual([false]);
});
