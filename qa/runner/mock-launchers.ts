import { posix } from "node:path";

/** Repository files below `qa/`. Tests also pass synthetic trees. */
export type Tree = { files: readonly string[]; read: (path: string) => string };

/** One production engine start whose journey bootstraps with the mock provider. */
export type MockStart = { launcher: string; command: string; optsIn: boolean };

const OPT_IN = "SUBKIT_ALLOW_MOCK=1";
const LAUNCHER_LIBRARY = "qa/lib/launcher.sh";
const SMOKE = "qa/smoke.mjs";
const LIBRARY_START = /(?:^|\s)qa_launcher_start_(?:docker_)?engine(?:\s|$)/;
// The bootstrap request field in JavaScript, TypeScript or Python, or the CLI flag.
const MOCK_BOOTSTRAP =
  /llm_provider["']?\s*[:=][^,;\n]*["']mock["']|--llm-provider["']?[\s,=]+["']?mock\b/;
const DRIVER = /\.(?:mjs|js|ts|py)$/;
const SHELL = /\.sh$/;
const PLAYWRIGHT_CONFIG = /\.config\.(?:mjs|js|ts)$/;
const COMPOSE_FILE = /\.ya?ml$/;
const TEST_FILE = /\.test\.\w+$|(?:^|\/)test_[^/]*$|_test\.py$/;
const OPTIONS_WITH_VALUE = new Set(["--wait-timeout", "--timeout", "--pull", "--scale"]);

/** One element per command: continued lines joined, comments dropped. */
function commandLines(shell: string): string[] {
  return shell
    .replace(/\\\n\s*/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

function expandBraces(token: string): string[] {
  const group = token.match(/^(.*?)\{([^{}]*)\}(.*)$/);
  if (!group) return [token];
  const [, head = "", choices = "", tail = ""] = group;
  return choices.split(",").flatMap((choice) => expandBraces(head + choice + tail));
}

function matchingFiles(path: string, tree: Tree): string[] {
  if (!path.includes("*")) return tree.files.includes(path) ? [path] : [];
  const pattern = path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
  const name = new RegExp(`^${pattern}$`);
  return tree.files.filter((file) => name.test(file));
}

/** Files a shell text names, seen from `directory`. A variable inside a file name matches any value. */
function referencedFiles(shell: string, directory: string, tree: Tree, kind: RegExp): string[] {
  const words = shell
    .replace(/["']/g, "")
    .replace(/\$\{\w+:-([^{}]*)\}/g, "$1")
    .replace(/\$\([^()]*\)|\$\{[^{}]*\}|\$\w+/g, "*")
    .match(/[\w*./{},-]+/g);
  const found = new Set<string>();
  for (const word of new Set((words ?? []).flatMap(expandBraces))) {
    if (!kind.test(word)) continue;
    const path = word.replace(/^.*\*\/(?=qa\/)/, "").replace(/^(?:\*?\/)+/, "");
    const bases = path.startsWith("qa/") ? ["."] : [directory, "qa/exploratory", "qa"];
    for (const base of bases) {
      const matches = matchingFiles(posix.normalize(posix.join(base, path)), tree);
      for (const file of matches) found.add(file);
      if (matches.length > 0) break;
    }
  }
  return [...found];
}

const inside = (directory: string, path: string) =>
  directory === "." || path.startsWith(`${directory}/`);

/** The files a Playwright config runs: Playwright finds them itself, so no other file names them. */
function playwrightTests(config: string, source: string, tree: Tree): string[] {
  const testDir = source.match(/\btestDir\s*:\s*["'`]([^"'`]+)["'`]/)?.[1] ?? ".";
  const directory = posix.join(posix.dirname(config), testDir).replace(/\/$/, "");
  return tree.files.filter((file) => DRIVER.test(file) && inside(directory, file));
}

/**
 * The local files a module imports, spawns or hands over by name, for example
 * `globalSetup: "./setup.ts"`. The extension is optional, as it is for the tools that load them.
 */
function namedModules(path: string, tree: Tree): string[] {
  const source = tree.read(path);
  const directory = posix.dirname(path);
  const relative = [...source.matchAll(/["'`]((?:\.{1,2}\/)?[\w./-]+)["'`]/g)]
    .map(([, name = ""]) => name)
    .filter((name) => name.startsWith(".") || DRIVER.test(name))
    .map((name) => (name.startsWith("qa/") ? name : posix.join(directory, name)));
  const imported = path.endsWith(".py")
    ? [...source.matchAll(/^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w., \t]+))/gm)]
        .flatMap(([, from, list = ""]) => from ?? list.split(",").map((name) => name.trim()))
        .map((name) => `${posix.join(directory, name.replace(/\s.*$/, "").replace(/\./g, "/"))}.py`)
    : [];
  return [...relative, ...imported].flatMap((name) =>
    ["", ".ts", ".mjs", ".js"]
      .map((extension) => name + extension)
      .filter((file) => tree.files.includes(file)),
  );
}

const modulesByTree = new WeakMap<Tree, Map<string, string[]>>();

/** The files that run directly with a module. Many launchers share modules, so each is read once. */
function directModules(path: string, tree: Tree): string[] {
  const known = modulesByTree.get(tree) ?? new Map<string, string[]>();
  modulesByTree.set(tree, known);
  const found = known.get(path) ?? [
    ...namedModules(path, tree),
    ...(PLAYWRIGHT_CONFIG.test(path) ? playwrightTests(path, tree.read(path), tree) : []),
  ];
  known.set(path, found);
  return found;
}

/** A journey and the local modules that run with it. */
function modulesOf(path: string, tree: Tree, seen = new Set<string>()): Set<string> {
  if (seen.has(path) || !DRIVER.test(path) || !tree.files.includes(path)) return seen;
  seen.add(path);
  for (const module of directModules(path, tree)) modulesOf(module, tree, seen);
  return seen;
}

/** The modules of a journey that complete the workspace bootstrap with the mock provider. */
function mockModules(journey: string, tree: Tree): string[] {
  return [...modulesOf(journey, tree)].filter((path) => {
    const source = tree.read(path);
    return (
      MOCK_BOOTSTRAP.test(source) || (source.includes(SMOKE) && /\[["']bootstrap["']/.test(source))
    );
  });
}

/** Whether a shell text sends the bootstrap request with the mock itself, for example with curl. */
function sendsMockBootstrap(shell: string): boolean {
  const text = shell.replace(/\\(?=["'])/g, "");
  if (MOCK_BOOTSTRAP.test(text)) return true;
  // The provider can come from a variable: `jq --arg provider mock '{llm_provider:$provider}'`.
  const variable = text.match(/llm_provider["']?\s*:["'\s]*\$\{?(\w+)/)?.[1];
  return variable !== undefined && new RegExp(`(?<!\\w)${variable}[\\s=]+["']?mock\\b`).test(text);
}

/**
 * The files that bootstrap with the mock when the shell file `path` runs these commands: journeys,
 * the file itself and its shell helpers. A helper that starts an engine is a launcher of its own.
 */
export function mockBootstraps(
  shell: string,
  path: string,
  tree: Tree,
  seen = new Set([path, LAUNCHER_LIBRARY]),
): string[] {
  const directory = posix.dirname(path);
  // The smoke script bootstraps with the mock only as `bootstrap <surface>` with a model.
  const lines = commandLines(shell).map((line) =>
    /smoke\.mjs\s+bootstrap(?!.*--without-model)/.test(line)
      ? line
      : line.replace(/\S*\bsmoke\.mjs/g, ""),
  );
  const text = lines.join("\n");
  const named = referencedFiles(text, directory, tree, DRIVER);
  // Without a config on the command line Playwright takes the one of the directory.
  const implicit =
    /\bplaywright["']?\s+test\b/.test(text) && !named.some((file) => PLAYWRIGHT_CONFIG.test(file))
      ? tree.files.filter(
          (file) => PLAYWRIGHT_CONFIG.test(file) && posix.dirname(file) === directory,
        )
      : [];
  const journeys = [...named, ...implicit];
  const helpers = referencedFiles(text, directory, tree, SHELL).filter((file) => !seen.has(file));
  for (const helper of helpers) seen.add(helper);
  return [
    ...(sendsMockBootstrap(text) ? [path] : []),
    ...journeys.flatMap((journey) => mockModules(journey, tree)),
    ...helpers
      .filter((helper) => !startsEngine(commandLines(tree.read(helper))))
      .flatMap((helper) => mockBootstraps(tree.read(helper), helper, tree, seen)),
  ];
}

/** Shows what `"${name[@]}"` can hold, from the assignments in the same launcher. */
function expandArrays(command: string, lines: readonly string[]): string {
  return command.replace(/"\$\{(\w+)\[@\]\}"/g, (_, name: string) =>
    lines
      .filter((line) => new RegExp(`(?:^|[\\s;])${name}\\+?=\\(`).test(line))
      .map((line) => line.slice(line.indexOf("(")))
      .join(" "),
  );
}

/** `docker compose up` for the whole stack or for the engine service. */
function startsComposeEngine(command: string): boolean {
  const options = command.match(/\sup\s+(-.*)$/)?.[1]?.split(/\s*(?:\d?>|[|;&])/)[0];
  if (options === undefined) return false;
  const words = options.split(/\s+/).filter(Boolean);
  const services = words.filter(
    (word, index) => !word.startsWith("-") && !OPTIONS_WITH_VALUE.has(words[index - 1] ?? ""),
  );
  return services.length === 0 || services.includes("engine");
}

/** `docker run` with the engine's master key or image, not another container. */
function startsEngineContainer(command: string): boolean {
  return /\bdocker run\b.*(?:\bMASTER_KEY\b|ENGINE_IMAGE|SUBKIT_IMAGE)/.test(command);
}

/** An engine process or container in production mode, which the release image sets by default. */
function startsProductionEngine(command: string, lines: readonly string[]): boolean {
  const mode = command.match(/(?<!\w)NODE_ENV=["']?(?:\$\{?(\w+)|(\w+))/);
  if (!mode) return startsEngineContainer(command);
  const [, variable, value] = mode;
  if (variable === undefined) return value === "production";
  return lines.some((line) => new RegExp(`(?<!\\w)${variable}=.*\\bproduction\\b`).test(line));
}

function startsEngine(lines: readonly string[]): boolean {
  return lines.some(
    (line) =>
      startsProductionEngine(line, lines) || LIBRARY_START.test(line) || startsComposeEngine(line),
  );
}

/** The engine environment that the launcher's own Compose files add. */
function composeEnvironment(files: readonly string[], tree: Tree): Record<string, unknown> {
  type Compose = { services?: { engine?: { environment?: Record<string, unknown> } } };
  const parsed = files.map((file) => Bun.YAML.parse(tree.read(file)) as Compose | null);
  return Object.assign({}, ...parsed.map((file) => file?.services?.engine?.environment ?? {}));
}

/** The launcher's own lines and those of the helpers it runs in its own name. */
function launcherLines(path: string, tree: Tree): string[] {
  const own = commandLines(tree.read(path));
  const helpers = own.flatMap((line) => {
    const files = referencedFiles(line, posix.dirname(path), tree, SHELL);
    return /^(?:source|\.)\s/.test(line)
      ? files
      : files.filter((file) => /^exec\s/.test(line) && file.startsWith("qa/lib/"));
  });
  return [
    ...own,
    ...helpers
      .filter((helper) => helper !== LAUNCHER_LIBRARY && helper !== path)
      .flatMap((helper) => commandLines(tree.read(helper))),
  ];
}

function shellStarts(path: string, tree: Tree): MockStart[] {
  const lines = launcherLines(path, tree);
  const shell = lines.join("\n");
  const directory = posix.dirname(path);
  const bootstraps = mockBootstraps(shell, path, tree);
  const exported = lines.some((line) => /^export\s/.test(line) && line.includes(OPT_IN));
  const overrides = composeEnvironment(referencedFiles(shell, directory, tree, COMPOSE_FILE), tree);
  // A local workspace is set up with its launch secret; such a journey only bootstraps elsewhere.
  const setUpByLaunchSecret = bootstraps.every(
    (file) => !SHELL.test(file) && tree.read(file).includes("QA_LOCAL_LAUNCH"),
  );
  return lines.flatMap((line): MockStart[] => {
    const command = expandArrays(line, lines);
    const start = (optsIn: boolean) => [{ launcher: path, command: line, optsIn }];
    const local = /DEPLOYMENT_MODE=local_workspace/.test(command);
    if (local && setUpByLaunchSecret) return [];
    if (startsProductionEngine(command, lines)) {
      const mock = bootstraps.length > 0 || /LLM_PROVIDER=mock\b/.test(command);
      // An opt-in in front of `docker run` does not reach the container.
      const environment = command.slice(Math.max(0, command.search(/\bdocker run\b/)));
      return mock ? start(environment.includes(OPT_IN)) : [];
    }
    if (bootstraps.length === 0) return [];
    if (LIBRARY_START.test(command) && !command.includes("()"))
      return (overrides.NODE_ENV ?? "production") === "production"
        ? start(/\s--(?:allow-mock|mock-provider)\b/.test(command))
        : [];
    if (!startsComposeEngine(command)) return [];
    // The same command with the opt-in next to it is the other branch of a choice by suite.
    const chosenBySuite = lines.includes(`${OPT_IN} ${line}`);
    return start(
      command.slice(0, command.search(/\sup\s/)).includes(OPT_IN) ||
        exported ||
        chosenBySuite ||
        String(overrides.SUBKIT_ALLOW_MOCK) === "1",
    );
  });
}

/** Calls that run `docker compose up` from a script, with their argument list as a command line. */
function scriptComposeStarts(source: string): { call: string; command: string }[] {
  // The call reaches to its closing parenthesis, one nested level included.
  const calls = source.match(/\w+\((?:[^()]|\([^()]*\))*["']up["'](?:[^()]|\([^()]*\))*\)/g) ?? [];
  return calls
    .map((call) => {
      const list = call.slice(call.search(/["']up["']/)).split(/\]|\{/)[0] ?? "";
      const words = [...list.matchAll(/["']([^"']*)["']/g)].map(([, word = ""]) => word);
      return { call, command: `compose ${words.join(" ")}` };
    })
    .filter(({ command }) => startsComposeEngine(command));
}

/** Journeys that start their own engine from JavaScript, TypeScript or Python. */
function scriptStarts(path: string, tree: Tree): MockStart[] {
  const source = tree.read(path);
  const optsIn = (text: string) => /SUBKIT_ALLOW_MOCK["']?\s*:\s*["']1["']/.test(text);
  const environments = (
    source.match(/\{[^{}]*\bNODE_ENV["']?\s*:\s*["']production[^{}]*\}/g) ?? []
  ).filter((environment) => !environment.includes("local_workspace"));
  const composeStarts = scriptComposeStarts(source);
  if (environments.length + composeStarts.length === 0) return [];
  const bootstraps = mockModules(path, tree).length > 0;
  return [
    ...environments
      .filter((environment) => bootstraps || /LLM_PROVIDER["']?\s*:\s*["']mock/.test(environment))
      .map((command) => ({ launcher: path, command, optsIn: optsIn(command) })),
    ...composeStarts
      .filter(() => bootstraps)
      .map(({ call }) => ({ launcher: path, command: call, optsIn: optsIn(call) })),
  ];
}

/** Every production engine start below `qa/` that has to serve a mock bootstrap. */
export function mockStarts(tree: Tree): MockStart[] {
  return tree.files
    .filter((path) => !TEST_FILE.test(path) && !path.startsWith("qa/runner/"))
    .flatMap((path) => {
      if (SHELL.test(path)) return shellStarts(path, tree);
      return DRIVER.test(path) ? scriptStarts(path, tree) : [];
    });
}

/**
 * Mock bootstraps in the directory of a launcher that the discovery ties to no launcher at all. Such
 * a suite runs its bootstrap in a way this module does not know yet, so its opt-in is unchecked.
 */
export function unfollowedBootstraps(tree: Tree): string[] {
  const scripts = tree.files.filter(
    (path) => !TEST_FILE.test(path) && !path.startsWith("qa/runner/"),
  );
  const shells = scripts.filter((path) => SHELL.test(path));
  const launchers = shells.filter((path) => startsEngine(launcherLines(path, tree)));
  const followed = new Set(shells.flatMap((path) => mockBootstraps(tree.read(path), path, tree)));
  // A start with LLM_PROVIDER=mock in its own command is judged whatever its journey does.
  const judged = new Set(mockStarts(tree).map((start) => start.launcher));
  const unjudged = new Set(
    launchers.filter((path) => !judged.has(path)).map((path) => posix.dirname(path)),
  );
  return scripts.filter(
    (path) =>
      DRIVER.test(path) &&
      unjudged.has(posix.dirname(path)) &&
      !followed.has(path) &&
      MOCK_BOOTSTRAP.test(tree.read(path)),
  );
}
