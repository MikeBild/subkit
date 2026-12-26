# PROJ-11 design: import cycles and environment reads in the engine audit

## Shape

Two new checks in `apps/engine/scripts/audit-invariants.ts`, each with a pure core module:

| Check id | Core module | What it decides |
| --- | --- | --- |
| `import_cycles` | `apps/engine/scripts/audit/import-cycles.ts` | runtime import graph, strongly connected components, comparison with the allowlist |
| `env_read_locality` | `apps/engine/scripts/audit/env-reads.ts` | scope (which files) and hits (which syntax-tree nodes read the environment) |

`audit-invariants.ts` only wires them: it lists the files, hands parsed trees from the shared ratchet `SourceCache` to the cores and reads/writes the allowlist file. Sharing the cache means every engine file is parsed once for all checks, which keeps the runtime cost (AC-6) near zero.

## import_cycles (AC-1, AC-2, AC-3)

- Files: every `.ts`/`.tsx` under `apps/engine/src` except `.d.ts`; scripts under `apps/engine/scripts/` are outside it.
- Edges: `collectImportsFromSource` (TypeScript AST, AC-5) for static imports, `export … from` re-exports (so `index.ts` barrels count), `import x = require()` and dynamic `import("…")`. Type-only imports (`import type`, `import { type A }`, `export type`, `import("…")` in type position) are skipped. Specifiers resolve through `resolveSpecifier` (relative paths and the `@engine/*` tsconfig alias); edges that leave the scope are dropped.
- Cycles: iterative Tarjan SCC. Each component of two or more files (or a file importing itself) is one cycle, reported as a depth-first walk along its imports starting at its smallest path (for a simple cycle this is exactly the import order).
- Allowlist `apps/engine/scripts/audit/allowlists/import-cycles.txt`: one cycle per line, files joined by ` -> `, `#` comments. Comparison is by file set:
  - a cycle whose files all sit on one line passes (equal or shrunk; a shrunk one adds a note);
  - any other cycle fails as new or grown (a new file joined, or two listed cycles merged);
  - a line with no cycle inside it fails as stale, so fixed cycles leave the list.
- `--update-baseline` drops fixed cycles and tightens shrunk ones; `--accept-new` also admits new cycles (reviewed reset only), like the budget ratchets.
- Failure text: short cycles are listed in full; for long ones (the existing 1058-file component) the message names the new files and the shortest loop through the first of them, which is what a person needs to break it.
- The test pins the committed allowlist to at most its starting size (8 cycles, 1083 file entries, re-baselined when main was merged in), so it can only shrink.

## env_read_locality (AC-4, AC-5)

- Scope: `apps/engine/src/**/*.ts(x)` except `src/env.ts`, `src/config/**`, `.d.ts` and test paths as `isTestPath` defines them (`*.test.ts`, `-fixtures.ts`, `tests/`, `__tests__/`, `test-helpers/`).
- Hits from the syntax tree: `<host>.env` and `<host>["env"]` where host is `process`, `Bun`, `globalThis.process`, `globalThis.Bun`, `require("process"|"node:process"|"bun")` or a default/namespace/`import =` binding of those modules; `const { env } = <host>`; named `env` imports and re-exports from `process`, `node:process` and `bun`, under any local name. This covers `process.env.X`, `process.env[...]` and destructuring from `process.env`, because each contains the `process.env` node.
- Writes count too; the existing `process_env` ratchet stays unchanged next to it.
- Today there are no hits, so the check has no allowlist.

## Tests

- `apps/engine/scripts/__tests__/import-cycles.test.ts`: two-file fixture fails and passes with each type-only form, dynamic import, barrel re-export, alias, acyclic pass, SCC listing, shortest loop, allowlist compare/shrink/parse, committed allowlist ceiling.
- `apps/engine/scripts/__tests__/env-reads.test.ts`: one fixture per form fails, a one-line-per-form fixture hits every line once, clean code passes, scope rules.

## Part plan

One part; fits a single run.
