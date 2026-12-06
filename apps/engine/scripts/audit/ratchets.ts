import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import type ts from "typescript";
import {
  type Budgets,
  compareBudgets,
  parseBudgets,
  renderBudgets,
  shrinkBudgets,
} from "./budgets.ts";
import {
  backoffHelperHits,
  canonicalHashHelperHits,
  emptyCatchHits,
  httpErrorThrowHits,
  isApiInternalImport,
  statusWriterHits,
  thenWithAwaitHits,
} from "./code-shape.ts";
import { listFiles } from "./files.ts";
import { germanTextLines, isGermanTextScope } from "./german-text.ts";
import { parseTsconfigPaths } from "./import-graph.ts";
import { collectImportsFromSource, parseSource, resolveImport } from "./imports.ts";
import { assertCompletePureTargetInventory, discoverPureTargets } from "./pure-targets.ts";
import {
  COMPOSITION_ROOTS,
  conversationsLeafHits,
  crossAppEngineImportHits,
  dbImportHits,
  effectHits,
  getDbCallHits,
  getDbFallbackHits,
  isGetDbFallbackScope,
  isTestPath,
  lineCount,
  lintSuppressionHits,
  processEnvHits,
  pureCoreImportHits,
  type ResolvedImport,
  subsystemEntryHits,
  vendorImportHits,
} from "./rules.ts";
import { findTransitivePurityHits } from "./transitive-purity.ts";
import { routeSchemaHits, toolSchemaHits } from "./zod-boundaries.ts";

const SIZE_LIMIT = 600;

const isTs = (p: string) => p.endsWith(".ts") || p.endsWith(".tsx");

class SourceCache {
  private readonly texts = new Map<string, string>();
  private readonly trees = new Map<string, ts.SourceFile>();
  private readonly imports = new Map<string, ResolvedImport[]>();

  constructor(readonly repo: string) {}

  text(rel: string): string {
    let text = this.texts.get(rel);
    if (text === undefined) {
      text = readFileSync(join(this.repo, rel), "utf8");
      this.texts.set(rel, text);
    }
    return text;
  }

  tree(rel: string): ts.SourceFile {
    let sf = this.trees.get(rel);
    if (!sf) {
      sf = parseSource(rel, this.text(rel));
      this.trees.set(rel, sf);
    }
    return sf;
  }

  resolvedImports(rel: string): ResolvedImport[] {
    let refs = this.imports.get(rel);
    if (!refs) {
      const exists = (p: string) => existsSync(join(this.repo, p));
      refs = collectImportsFromSource(this.tree(rel)).map((imp) => ({
        ...imp,
        resolved: resolveImport(rel, imp.specifier, exists),
      }));
      this.imports.set(rel, refs);
    }
    return refs;
  }

  exists(rel: string): boolean {
    return existsSync(join(this.repo, rel));
  }

  tracked(predicate: (rel: string) => boolean): string[] {
    return execFileSync("git", ["ls-files"], { cwd: this.repo, encoding: "utf8" })
      .split("\n")
      .filter((rel) => rel !== "" && predicate(rel) && existsSync(join(this.repo, rel)));
  }

  list(roots: readonly string[], predicate: (rel: string) => boolean): string[] {
    const out = new Set<string>();
    for (const root of roots) {
      for (const abs of listFiles(join(this.repo, root), (p) => isTs(p))) {
        const rel = relative(this.repo, abs);
        if (predicate(rel)) out.add(rel);
      }
    }
    return [...out].sort();
  }
}

interface Ratchet {
  id: string;
  allowlist: string;
  rule: string;
  unit: string;
  measure(cache: SourceCache): Map<string, number>;
}

function countBy(files: readonly string[], count: (rel: string) => number): Map<string, number> {
  const out = new Map<string, number>();
  for (const rel of files) {
    const n = count(rel);
    if (n > 0) out.set(rel, n);
  }
  return out;
}

function oversized(cache: SourceCache, files: readonly string[]): Map<string, number> {
  return countBy(files, (rel) => {
    const lines = lineCount(cache.text(rel));
    return lines > SIZE_LIMIT ? lines : 0;
  });
}

const ENGINE = "apps/engine/src";

function purityScopes(cache: SourceCache) {
  const readConfig = (path: string) => {
    try {
      return readFileSync(join(cache.repo, path), "utf8");
    } catch {
      return "{}";
    }
  };
  return [
    parseTsconfigPaths("", readConfig("tsconfig.json")),
    parseTsconfigPaths("apps/cockpit", readConfig("apps/cockpit/tsconfig.json")),
  ];
}

export const RATCHETS: readonly Ratchet[] = [
  {
    id: "route_size",
    allowlist: "route-size.txt",
    rule: `http/routes/**/*.ts above ${SIZE_LIMIT} lines; split per resource`,
    unit: "lines",
    measure: (cache) =>
      oversized(
        cache,
        cache.list([`${ENGINE}/http/routes`], (rel) => !isTestPath(rel)),
      ),
  },
  {
    id: "test_file_size",
    allowlist: "test-file-size.txt",
    rule: `*.test.ts(x) above ${SIZE_LIMIT} lines; split per behavior or move setup into test-helpers`,
    unit: "lines",
    measure: (cache) =>
      oversized(
        cache,
        cache.list(["apps", "packages", "tests", "scripts"], (rel) => /\.test\.tsx?$/.test(rel)),
      ),
  },
  {
    id: "no_db_in_routes_and_tools",
    allowlist: "db-in-routes-and-tools.txt",
    rule: "runtime drizzle-orm or db/schema import in http/routes/** or conversations/tools/**; move the query into the subsystem service",
    unit: "imports",
    measure: (cache) =>
      countBy(
        cache.list(
          [`${ENGINE}/http/routes`, `${ENGINE}/conversations/tools`],
          (rel) => !isTestPath(rel),
        ),
        (rel) => dbImportHits(cache.resolvedImports(rel)).length,
      ),
  },
  {
    id: "no_getdb_fallback",
    allowlist: "getdb-fallback.txt",
    rule: "`?? getDb()` in a service.ts, connectors/egress-guard.ts or engine-client/index.ts; pass the executor explicitly",
    unit: "fallbacks",
    measure: (cache) =>
      countBy(
        cache.list([ENGINE], isGetDbFallbackScope),
        (rel) => getDbFallbackHits(cache.tree(rel)).length,
      ),
  },
  {
    id: "pure_core",
    allowlist: "pure-core.txt",
    rule: "a canonical pure target or runtime helper reaching db/, llm/, audit/, queue/, filesystem/network/process I/O, unresolved require/dynamic imports, clock or entropy",
    unit: "hits",
    measure: (cache) => {
      const files = cache.list(
        [ENGINE, "apps/cockpit/src", "apps/subkit/src", "packages"],
        () => true,
      );
      assertCompletePureTargetInventory(files);
      const scopes = purityScopes(cache);
      return countBy(
        discoverPureTargets(files).map((target) => target.path),
        (rel) => {
          const direct =
            pureCoreImportHits(cache.resolvedImports(rel)).length +
            effectHits(cache.tree(rel)).length;
          const transitive = findTransitivePurityHits({
            target: rel,
            files,
            scopes,
            readText: (path) => (cache.exists(path) ? cache.text(path) : null),
          }).filter((hit) => hit.chain.length > 1).length;
          return direct + transitive;
        },
      );
    },
  },
  {
    id: "conversations_leaf",
    allowlist: "conversations-leaf.txt",
    rule: "production import of conversations/** from outside conversations/ other than conversations/tools/index.ts or conversations/types.ts",
    unit: "imports",
    measure: (cache) =>
      countBy(
        cache.list([ENGINE], (rel) => !isTestPath(rel)),
        (rel) => conversationsLeafHits(rel, cache.resolvedImports(rel)).length,
      ),
  },
  {
    id: "zod_at_boundaries",
    allowlist: "zod-at-boundaries.txt",
    rule: "createRoute handler in http/routes/** reading params, query or body without a matching request schema, or a ConversationTool without inputSchema",
    unit: "hits",
    measure: (cache) => {
      const routes = countBy(
        cache.list([`${ENGINE}/http/routes`], (rel) => !isTestPath(rel)),
        (rel) => routeSchemaHits(cache.tree(rel)).length,
      );
      const tools = countBy(
        cache.list([ENGINE], (rel) => !isTestPath(rel)),
        (rel) => toolSchemaHits(cache.tree(rel)).length,
      );
      const out = new Map(routes);
      for (const [rel, n] of tools) out.set(rel, (out.get(rel) ?? 0) + n);
      return out;
    },
  },
  {
    id: "vendor_sdk_in_adapters",
    allowlist: "vendor-sdk-imports.txt",
    rule: "runtime import of drizzle-orm or pg outside db/, */persistence/ or */adapters/; pg-boss outside queue/boss.ts; @modelcontextprotocol/* outside mcp/client/, mcp/transports/ or mcp/server.ts; ai or @ai-sdk/* outside llm/runtime/ (type-only imports are allowed); move the call behind a port in an adapter",
    unit: "imports",
    measure: (cache) =>
      countBy(
        cache.list([ENGINE], (rel) => !isTestPath(rel)),
        (rel) => vendorImportHits(rel, cache.resolvedImports(rel)).length,
      ),
  },
  {
    id: "cross_app_engine_imports",
    allowlist: "cross-app-engine-imports.txt",
    rule: "an app other than the engine, or a package, imports from apps/engine/src; only @engine/http/llms/* is allowed. Move the shared code to packages/shared or call the engine API",
    unit: "imports",
    measure: (cache) =>
      countBy(
        cache.list(
          [
            "apps/cockpit/src",
            "apps/subkit/src",
            "apps/desktop/src",
            "apps/clipper/src",
            "packages/shared/src",
            "packages/cli-core/src",
            "packages/ui/src",
            "packages/chat-ui/src",
          ].filter((root) => cache.exists(root)),
          () => true,
        ),
        (rel) => crossAppEngineImportHits(rel, cache.resolvedImports(rel)).length,
      ),
  },
  {
    id: "getdb_callers",
    allowlist: "getdb-callers.txt",
    rule: "getDb() call outside a process entry point (COMPOSITION_ROOTS in audit/rules.ts); receive the executor from the caller instead",
    unit: "calls",
    measure: (cache) =>
      countBy(
        cache.list([ENGINE], (rel) => !isTestPath(rel) && !COMPOSITION_ROOTS.has(rel)),
        (rel) => getDbCallHits(cache.tree(rel)).length,
      ),
  },
  {
    id: "subsystem_entry",
    allowlist: "subsystem-entry.txt",
    rule: "a top-level folder of apps/engine/src without index.ts, or a production import from another engine folder that bypasses its official entries; import the subsystem through its index.ts or a module directly in its public/ folder",
    unit: "imports",
    measure: (cache) => {
      const out = countBy(
        cache.list([ENGINE], (rel) => !isTestPath(rel)),
        (rel) => subsystemEntryHits(rel, cache.resolvedImports(rel)).length,
      );
      for (const entry of readdirSync(join(cache.repo, ENGINE), { withFileTypes: true })) {
        const index = `${ENGINE}/${entry.name}/index.ts`;
        if (entry.isDirectory() && !cache.exists(index)) out.set(index, 1);
      }
      return out;
    },
  },
  {
    id: "process_env",
    allowlist: "process-env.txt",
    rule: "process.env read or write outside apps/engine/src/env.ts and test-helpers/determinism/env.ts; read through env.ts",
    unit: "reads",
    measure: (cache) =>
      countBy(
        cache.list([ENGINE], () => true),
        (rel) => processEnvHits(rel, cache.tree(rel)).length,
      ),
  },
  {
    id: "lint_suppressions",
    allowlist: "lint-suppressions.txt",
    rule: "biome-ignore outside *.test.ts(x) files; fix the code or change the rule in biome.json with a reason",
    unit: "suppressions",
    measure: (cache) =>
      countBy(
        cache.list(["apps", "packages", "tests", "scripts"], (rel) => !/\.test\.tsx?$/.test(rel)),
        (rel) => lintSuppressionHits(cache.tree(rel)).length,
      ),
  },
  {
    id: "status_single_writer",
    allowlist: "status-writers.txt",
    rule: "`.update(table).set({ status })` for a table with a transition table (STATUS_WRITERS in audit/code-shape.ts) outside its guarded writer; call the writer so the move is checked against the table",
    unit: "writes",
    measure: (cache) =>
      countBy(
        cache.list([ENGINE], (rel) => !isTestPath(rel)),
        (rel) => statusWriterHits(rel, cache.tree(rel)).length,
      ),
  },
  {
    id: "no_empty_catch",
    allowlist: "empty-catch.txt",
    rule: "empty `catch {}` block or `.catch(() => {})` in engine production code; log the error through the logger or return it as a value",
    unit: "catches",
    measure: (cache) =>
      countBy(
        cache.list([ENGINE], (rel) => !isTestPath(rel)),
        (rel) => emptyCatchHits(cache.tree(rel)).length,
      ),
  },
  {
    id: "no_then_with_await",
    allowlist: "then-with-await.txt",
    rule: "`.then(` in an engine production file that also uses `await`; write the chain with await",
    unit: "thens",
    measure: (cache) =>
      countBy(
        cache.list([ENGINE], (rel) => !isTestPath(rel)),
        (rel) => thenWithAwaitHits(cache.tree(rel)).length,
      ),
  },
  {
    id: "canonical_json_and_sha256",
    allowlist: "canonical-json-sha256.txt",
    rule: "local canonical-JSON helper (JSON.stringify over sorted object keys) or sha256 helper outside crypto/; reuse the shared helper once crypto/ owns it",
    unit: "helpers",
    measure: (cache) =>
      countBy(
        cache.list(
          [ENGINE, "packages"],
          (rel) => !isTestPath(rel) && !rel.startsWith(`${ENGINE}/crypto/`),
        ),
        (rel) => canonicalHashHelperHits(cache.tree(rel)).length,
      ),
  },
  {
    id: "backoff_helpers",
    allowlist: "backoff-helpers.txt",
    rule: "local backoff or Retry-After helper outside packages/shared/src/backoff.ts; use the shared helper",
    unit: "helpers",
    measure: (cache) =>
      countBy(
        cache.list(
          [ENGINE, "packages"],
          (rel) => !isTestPath(rel) && rel !== "packages/shared/src/backoff.ts",
        ),
        (rel) => backoffHelperHits(cache.tree(rel)).length,
      ),
  },
  {
    id: "http_error_outside_http",
    allowlist: "http-error-outside-http.txt",
    rule: "`new HttpError` in engine production code outside http/ and api/; return the outcome as a value and let the operation translate it",
    unit: "throws",
    measure: (cache) =>
      countBy(
        cache.list(
          [ENGINE],
          (rel) =>
            !isTestPath(rel) &&
            !rel.startsWith(`${ENGINE}/http/`) &&
            !rel.startsWith(`${ENGINE}/api/`),
        ),
        (rel) => httpErrorThrowHits(cache.tree(rel)).length,
      ),
  },
  {
    id: "routes_through_api_entry",
    allowlist: "routes-api-internals.txt",
    rule: "http/routes/** importing api/ internals instead of api/index.ts; import the api subsystem through its index.ts",
    unit: "imports",
    measure: (cache) =>
      countBy(
        cache.list([`${ENGINE}/http/routes`], (rel) => !isTestPath(rel)),
        (rel) =>
          cache
            .resolvedImports(rel)
            .filter((imp) => !imp.typeOnly && isApiInternalImport(imp.resolved)).length,
      ),
  },
  {
    id: "no_german_outside_locales",
    allowlist: "german-text.txt",
    rule: "German text outside the locale homes in audit/german-text.ts; translate internal text to English and move text people read into the i18n catalog with an en and a de entry",
    unit: "lines",
    measure: (cache) =>
      countBy(cache.tracked(isGermanTextScope), (rel) => germanTextLines(cache.text(rel)).length),
  },
];

interface RatchetResult {
  id: string;
  status: "PASS" | "FAIL";
  message: string;
}

function allowlistPath(repo: string, ratchet: Ratchet): string {
  return join(repo, "apps/engine/scripts/audit/allowlists", ratchet.allowlist);
}

function readBudgets(repo: string, ratchet: Ratchet): Budgets {
  try {
    return parseBudgets(readFileSync(allowlistPath(repo, ratchet), "utf8"));
  } catch {
    return new Map();
  }
}

export function createCache(repo: string): SourceCache {
  return new SourceCache(repo);
}

export function evaluateRatchet(repo: string, ratchet: Ratchet, cache: SourceCache): RatchetResult {
  const budgets = readBudgets(repo, ratchet);
  const report = compareBudgets(ratchet.measure(cache), budgets);
  const where = `apps/engine/scripts/audit/allowlists/${ratchet.allowlist}`;
  const staleNote =
    report.stale.length > 0
      ? `; ${report.stale.length} stale entr${report.stale.length === 1 ? "y" : "ies"} can be removed (--update-baseline)`
      : "";
  if (report.unlisted.length === 0 && report.grown.length === 0) {
    return {
      id: ratchet.id,
      status: "PASS",
      message:
        budgets.size === 0
          ? "no offenders, no allowlist"
          : `${budgets.size} allowlisted in ${where}, none new or grown${staleNote}`,
    };
  }
  const lines = [
    ...report.unlisted.map((v) => `${v.path} (${v.measure} ${ratchet.unit}, not allowlisted)`),
    ...report.grown.map(
      (v) => `${v.path} (${v.measure} ${ratchet.unit}, allowlisted budget ${v.budget})`,
    ),
  ];
  return {
    id: ratchet.id,
    status: "FAIL",
    message: `${lines.length} file(s) with ${ratchet.rule}; allowlist budgets only shrink (${where}):\n  ${lines.join("\n  ")}`,
  };
}

export function writeRatchetBaseline(
  repo: string,
  ratchet: Ratchet,
  cache: SourceCache,
  acceptNew: boolean,
): number {
  const path = allowlistPath(repo, ratchet);
  const budgets = shrinkBudgets(readBudgets(repo, ratchet), ratchet.measure(cache), acceptNew);
  if (budgets.size === 0) {
    rmSync(path, { force: true });
    return 0;
  }
  const header = [
    `Burndown allowlist for the audit-invariants \`${ratchet.id}\` check.`,
    `Rule: ${ratchet.rule}.`,
    `Format: <path from repo root>  <budget in ${ratchet.unit}>. A listed file fails once it exceeds its budget;`,
    "an unlisted file fails at the first hit. Budgets only shrink: fix the file, then run",
    "`bun run apps/engine/scripts/audit-invariants.ts --update-baseline` (lowers budgets, drops fixed files).",
    "`--accept-new` also admits new offenders; use it only for a reviewed baseline reset.",
  ];
  writeFileSync(path, renderBudgets(header, budgets));
  return budgets.size;
}
