import { basename, dirname, join, normalize } from "node:path/posix";
import ts from "typescript";
import {
  collectImportSites,
  collectImports,
  parseSource,
  resolveImport,
  resolveRepoPath,
} from "./imports.ts";

export interface AliasRule {
  pattern: string;
  targets: readonly string[];
}

export interface AliasScope {
  dir: string;
  rules: readonly AliasRule[];
}

const TEST_FILE = /\.(?:test|spec)\.(?:ts|tsx|js|jsx)$/;

export function isTestFile(path: string): boolean {
  return TEST_FILE.test(path);
}

const STORY_FILE = /\.stories\.(?:ts|tsx|js|jsx)$/;

export function isStoryFile(path: string): boolean {
  return STORY_FILE.test(path);
}

export function parseTsconfigPaths(dir: string, text: string): AliasScope {
  const parsed = ts.parseConfigFileTextToJson("tsconfig.json", text);
  const paths = (parsed.config as { compilerOptions?: { paths?: unknown } } | undefined)
    ?.compilerOptions?.paths;
  const rules: AliasRule[] = [];
  if (paths && typeof paths === "object") {
    for (const [pattern, targets] of Object.entries(paths as Record<string, unknown>)) {
      if (!Array.isArray(targets)) continue;
      rules.push({
        pattern,
        targets: targets.filter((t): t is string => typeof t === "string"),
      });
    }
  }
  return { dir, rules };
}

function scopeFor(from: string, scopes: readonly AliasScope[]): AliasScope | undefined {
  let best: AliasScope | undefined;
  for (const scope of scopes) {
    const inside = scope.dir === "" || from.startsWith(`${scope.dir}/`);
    if (inside && (!best || scope.dir.length > best.dir.length)) best = scope;
  }
  return best;
}

function matchRule(specifier: string, rule: AliasRule): string | null {
  const star = rule.pattern.indexOf("*");
  if (star === -1) return specifier === rule.pattern ? "" : null;
  const prefix = rule.pattern.slice(0, star);
  const suffix = rule.pattern.slice(star + 1);
  if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) return null;
  if (specifier.length < prefix.length + suffix.length) return null;
  return specifier.slice(prefix.length, specifier.length - suffix.length);
}

export function resolveSpecifier(
  from: string,
  specifier: string,
  scopes: readonly AliasScope[],
  exists: (repoPath: string) => boolean,
): string {
  if (specifier.startsWith(".")) return resolveImport(from, specifier, exists);
  const scope = scopeFor(from, scopes);
  if (!scope) return specifier;
  let best: { rule: AliasRule; rest: string } | undefined;
  for (const rule of scope.rules) {
    const rest = matchRule(specifier, rule);
    if (rest === null) continue;
    if (!best || rule.pattern.length > best.rule.pattern.length) best = { rule, rest };
  }
  if (!best) return specifier;
  const candidates = best.rule.targets.map((target) =>
    resolveRepoPath(normalize(join(scope.dir, target.replace("*", best.rest))), exists),
  );
  return candidates.find((c) => exists(c)) ?? candidates[0] ?? specifier;
}

type ReverseGraph = ReadonlyMap<string, ReadonlySet<string>>;

const DECLARATION_FILE = /\.d\.(?:ts|mts|cts)$/;

export function buildReverseGraph(
  files: readonly string[],
  readText: (repoPath: string) => string | null,
  scopes: readonly AliasScope[],
  exists: (repoPath: string) => boolean,
  options: { includeTypeOnly?: boolean; includeDeclarations?: boolean } = {},
): ReverseGraph {
  const out = new Map<string, Set<string>>();
  for (const file of files) {
    const text = readText(file);
    if (text === null) continue;
    for (const ref of collectImports(file, text)) {
      if (ref.typeOnly && options.includeTypeOnly === false) continue;
      const target = resolveSpecifier(file, ref.specifier, scopes, exists);
      if (options.includeDeclarations === false && DECLARATION_FILE.test(target)) continue;
      let importers = out.get(target);
      if (!importers) {
        importers = new Set();
        out.set(target, importers);
      }
      importers.add(file);
    }
  }
  return out;
}

export function buildAffectedGraph(
  files: readonly string[],
  readText: (repoPath: string) => string | null,
  scopes: readonly AliasScope[],
  exists: (repoPath: string) => boolean,
): ReverseGraph {
  return buildReverseGraph(files, readText, scopes, exists, {
    includeTypeOnly: false,
    includeDeclarations: false,
  });
}

const SOURCE_EXTENSION = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

export function pathVariants(path: string): string[] {
  const out = new Set([path]);
  if (SOURCE_EXTENSION.test(path)) {
    const bare = path.replace(SOURCE_EXTENSION, "");
    out.add(bare);
    if (basename(bare) === "index") out.add(dirname(bare));
  }
  return [...out];
}

function stemOf(path: string): string {
  return basename(path).replace(/\.[^.]+$/, "");
}

export function colocatedTests(module: string, testFiles: readonly string[]): string[] {
  const dir = dirname(module);
  const stem = stemOf(module);
  const dirs = new Set([dir, `${dir}/tests`, `${dir}/__tests__`]);
  return testFiles.filter(
    (t) => t !== module && dirs.has(dirname(t)) && basename(t).startsWith(`${stem}.`),
  );
}

interface Selection {
  tests: string[];
  reasons: Map<string, string>;
}

export function sourceReferenceKey(path: string): string {
  return path.split("/").slice(-2).join("/");
}

const QUOTE = "[\"'`]";
const SEGMENT = "[^\"'`\\s]*";
const QUOTES = "\"'`";
const MAX_JOIN_SEGMENTS = 8;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isSpace(char: string | undefined): boolean {
  return char !== undefined && /\s/.test(char);
}

function skipSpaceBack(text: string, end: number): number {
  let at = end;
  while (at > 0 && isSpace(text[at - 1])) at -= 1;
  return at;
}

function precedingListLiterals(text: string, start: number, limit: number): string[] {
  const out: string[] = [];
  let at = start;
  while (out.length < limit) {
    let cursor = skipSpaceBack(text, at);
    if (text[cursor - 1] !== ",") break;
    cursor = skipSpaceBack(text, cursor - 1);
    const quote = text[cursor - 1];
    if (quote === undefined || !QUOTES.includes(quote)) break;
    let open = cursor - 2;
    while (open >= 0 && !QUOTES.includes(text[open] ?? "") && !isSpace(text[open])) open -= 1;
    if (open < 0 || text[open] !== quote) break;
    out.unshift(text.slice(open + 1, cursor - 1));
    at = open;
  }
  return out;
}

function resolvesFromTest(
  literal: string,
  path: string,
  testPath: string,
  exists?: (repoPath: string) => boolean,
): boolean {
  if (literal.startsWith("/")) return false;
  if (literal.startsWith(".")) return normalize(join(dirname(testPath), literal)) === path;
  for (let dir = dirname(testPath); ; dir = dirname(dir)) {
    const candidate = normalize(join(dir, literal));
    if (candidate === path) return true;
    if (!exists || exists(candidate) || dir === "." || dir === "") return false;
  }
}

export function referencesSource(
  testText: string,
  path: string,
  testPath?: string,
  exists?: (repoPath: string) => boolean,
): boolean {
  const key = sourceReferenceKey(path);
  const name = basename(path);
  const names = (literal: string) =>
    literal === path || literal === key || literal.endsWith(`/${key}`);
  const resolves = (literal: string) =>
    testPath !== undefined && resolvesFromTest(literal, path, testPath, exists);
  const pattern = new RegExp(`${QUOTE}(${SEGMENT})${escapeRegExp(name)}${QUOTE}`, "g");
  for (const match of testText.matchAll(pattern)) {
    const prefix = match[1] ?? "";
    if (prefix !== "" && !prefix.endsWith("/")) continue;
    const own = `${prefix}${name}`;
    const earlier = precedingListLiterals(testText, match.index, MAX_JOIN_SEGMENTS);
    for (let take = 0; take <= earlier.length; take += 1) {
      const parts = [...earlier.slice(earlier.length - take), own].filter((part) => part !== "");
      const literal = join(...parts);
      if (names(literal) || resolves(literal)) return true;
    }
  }
  return false;
}

function leftOutOfRuntimeGraph(ref: { specifier: string; typeOnly: boolean }): boolean {
  return ref.typeOnly || DECLARATION_FILE.test(ref.specifier);
}

export function withoutTypeOnlySpecifiers(file: string, text: string): string {
  const sites = collectImportSites(parseSource(file, text)).filter((site) =>
    leftOutOfRuntimeGraph(site.ref),
  );
  if (sites.length === 0) return text;
  let out = "";
  let at = 0;
  for (const site of sites) {
    out += text.slice(at, site.start) + " ".repeat(site.end - site.start);
    at = site.end;
  }
  return out + text.slice(at);
}

export type TextReferences = "every-literal" | "outside-type-imports";

type SelectInput = {
  changed: readonly string[];
  testFiles: readonly string[];
  reverse: ReverseGraph;
  depth: number;
  testText?: (test: string) => string;
  exists?: (repoPath: string) => boolean;
};

export function selectAffected(
  input: SelectInput & { textReferences?: TextReferences },
): Selection {
  const tests = new Set(input.testFiles);
  const reasons = new Map<string, string>();
  const add = (test: string, reason: string) => {
    if (tests.has(test) && !reasons.has(test)) reasons.set(test, reason);
  };
  for (const path of input.changed) {
    if (isTestFile(path)) add(path, "changed");
    else for (const t of colocatedTests(path, input.testFiles)) add(t, `colocated with ${path}`);
  }
  let frontier = new Map<string, string>();
  for (const path of input.changed) for (const v of pathVariants(path)) frontier.set(v, path);
  const seen = new Set(frontier.keys());
  for (let level = 1; level <= input.depth && frontier.size > 0; level += 1) {
    const next = new Map<string, string>();
    for (const [target, origin] of frontier) {
      for (const importer of input.reverse.get(target) ?? []) {
        add(importer, `imports ${origin} (depth ${level})`);
        for (const v of pathVariants(importer)) {
          if (seen.has(v)) continue;
          seen.add(v);
          next.set(v, origin);
        }
      }
    }
    frontier = next;
  }
  if (input.testText) {
    const sources = input.changed.filter((path) => !isTestFile(path));
    for (const test of input.testFiles) {
      if (reasons.has(test)) continue;
      const raw = input.testText(test);
      let masked: string | undefined;
      const reads = (path: string) => {
        if (!referencesSource(raw, path, test, input.exists)) return false;
        if (input.textReferences !== "outside-type-imports") return true;
        masked ??= withoutTypeOnlySpecifiers(test, raw);
        return referencesSource(masked, path, test, input.exists);
      };
      for (const path of sources) if (reads(path)) add(test, `reads ${path} as text`);
    }
  }
  return { tests: [...reasons.keys()].sort(), reasons };
}

export function selectWithinBudget(
  select: (depth: number) => Selection,
  depth: number,
  directFrom: number | null,
): { selection: Selection; depth: number; wide: number | null } {
  const selection = select(depth);
  if (directFrom === null || depth <= 1 || selection.tests.length < directFrom)
    return { selection, depth, wide: null };
  return { selection: select(1), depth: 1, wide: selection.tests.length };
}

export function selectRuntimeAffected(input: SelectInput): Selection {
  return selectAffected({ ...input, textReferences: "outside-type-imports" });
}

const DOCKER_ONLY = /\.docker\.test\.(?:ts|tsx|js|jsx)$/;

export interface SkippedTest {
  file: string;
  reason: string;
}

export type DockerStatus = { kind: "available" } | { kind: "unavailable"; reason: string };

export function dockerStatus(
  env: Readonly<Record<string, string | undefined>>,
  dockerResponds: () => boolean,
): DockerStatus {
  if (env.SKIP_DOCKER === "1") return { kind: "unavailable", reason: "SKIP_DOCKER=1 is set" };
  if (dockerResponds()) return { kind: "available" };
  return {
    kind: "unavailable",
    reason: "`docker info` failed, so Docker is not available",
  };
}

export function partitionRunnable(
  tests: readonly string[],
  docker: () => DockerStatus,
): { run: string[]; skipped: SkippedTest[] } {
  if (!tests.some((file) => DOCKER_ONLY.test(file))) return { run: [...tests], skipped: [] };
  const status = docker();
  if (status.kind === "available") return { run: [...tests], skipped: [] };
  const run: string[] = [];
  const skipped: SkippedTest[] = [];
  for (const file of tests) {
    if (DOCKER_ONLY.test(file)) skipped.push({ file, reason: `needs Docker and ${status.reason}` });
    else run.push(file);
  }
  return { run, skipped };
}

const OWN_PRELOAD_ROOTS = ["apps/desktop/"] as const;

export function testInvocation(file: string): { cwd: string; target: string } {
  const root = OWN_PRELOAD_ROOTS.find((prefix) => file.startsWith(prefix));
  if (root === undefined) return { cwd: "", target: `./${file}` };
  return { cwd: root.slice(0, -1), target: `./${file.slice(root.length)}` };
}

export interface RunOutcome {
  file: string;
  exitCode: number;
  output: string;
}

export async function runPool<T, R>(
  items: readonly T[],
  workers: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await run(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(workers, items.length)) }, lane));
  return results;
}

interface AffectedArgs {
  list: boolean;
  depth: number | null;
  directFrom: number | null;
  workers: number;
  range: string | null;
}

export function parseAffectedArgs(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): AffectedArgs | { error: string } {
  const workersRaw = env.SUBKIT_TEST_WORKERS ?? "4";
  const out: AffectedArgs = {
    list: false,
    depth: null,
    directFrom: null,
    workers: Number(workersRaw),
    range: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] as string;
    if (arg === "--list") out.list = true;
    else if (arg === "--depth" || arg === "--workers" || arg === "--direct-from") {
      const value = Number(argv[i + 1]);
      if (!Number.isInteger(value) || value < (arg === "--depth" ? 0 : 1)) {
        return {
          error: `${arg} needs ${arg === "--depth" ? "a non-negative" : "a positive"} integer`,
        };
      }
      if (arg === "--depth") out.depth = value;
      else if (arg === "--direct-from") out.directFrom = value;
      else out.workers = value;
      i += 1;
    } else if (arg.startsWith("--")) return { error: `unknown option: ${arg}` };
    else if (out.range === null) out.range = arg;
    else return { error: `unexpected argument: ${arg}` };
  }
  if (!Number.isInteger(out.workers) || out.workers < 1) {
    return { error: "SUBKIT_TEST_WORKERS must be a positive integer" };
  }
  return out;
}

export function diffArgs(range: string | null): string[] {
  return range === null ? ["diff", "--name-only", "HEAD"] : ["diff", "--name-only", range];
}

export function summarize(outcomes: readonly RunOutcome[]): { text: string; failed: number } {
  const failed = outcomes.filter((o) => o.exitCode !== 0);
  const lines = [`${outcomes.length - failed.length} passed, ${failed.length} failed`];
  for (const f of failed) lines.push(`  FAIL ${f.file} (exit ${f.exitCode})`);
  return { text: lines.join("\n"), failed: failed.length };
}
