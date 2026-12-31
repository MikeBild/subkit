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

/** A journey and the local modules it imports. */
function modulesOf(path: string, tree: Tree, seen = new Set<string>()): Set<string> {
  if (seen.has(path) || !tree.files.includes(path)) return seen;
  seen.add(path);
  const imports = tree.read(path).matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g);
  for (const [, target = ""] of imports)
    modulesOf(posix.normalize(posix.join(posix.dirname(path), target)), tree, seen);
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

/** The mock-bootstrapping modules behind every journey these commands name. */
export function mockBootstraps(shell: string, directory: string, tree: Tree): string[] {
  // The smoke script bootstraps with the mock only as `bootstrap <surface>` with a model.
  const lines = commandLines(shell).map((line) =>
    /smoke\.mjs\s+bootstrap(?!.*--without-model)/.test(line)
      ? line
      : line.replace(/\S*\bsmoke\.mjs/g, ""),
  );
  return referencedFiles(lines.join("\n"), directory, tree, DRIVER).flatMap((journey) =>
    mockModules(journey, tree),
  );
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
  const bootstraps = mockBootstraps(shell, directory, tree);
  const exported = lines.some((line) => /^export\s/.test(line) && line.includes(OPT_IN));
  const overrides = composeEnvironment(referencedFiles(shell, directory, tree, COMPOSE_FILE), tree);
  // A local workspace is set up with its launch secret; such a journey only bootstraps elsewhere.
  const setUpByLaunchSecret = bootstraps.every((file) =>
    tree.read(file).includes("QA_LOCAL_LAUNCH"),
  );
  return lines.flatMap((line): MockStart[] => {
    const command = expandArrays(line, lines);
    const start = (optsIn: boolean) => [{ launcher: path, command: line, optsIn }];
    const local = /DEPLOYMENT_MODE=local_workspace/.test(command);
    if (local && setUpByLaunchSecret) return [];
    if (/NODE_ENV=production/.test(command)) {
      const mock = bootstraps.length > 0 || /LLM_PROVIDER=mock\b/.test(command);
      return mock ? start(command.includes(OPT_IN)) : [];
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

/** Journeys that spawn their own engine from JavaScript, TypeScript or Python. */
function scriptStarts(path: string, tree: Tree): MockStart[] {
  const environments = tree
    .read(path)
    .match(/\{[^{}]*\bNODE_ENV["']?\s*:\s*["']production[^{}]*\}/g);
  return (environments ?? [])
    .filter((environment) => !environment.includes("local_workspace"))
    .filter(
      (environment) =>
        /LLM_PROVIDER["']?\s*:\s*["']mock/.test(environment) || mockModules(path, tree).length > 0,
    )
    .map((environment) => ({
      launcher: path,
      command: environment,
      optsIn: /SUBKIT_ALLOW_MOCK["']?\s*:\s*["']1["']/.test(environment),
    }));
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
