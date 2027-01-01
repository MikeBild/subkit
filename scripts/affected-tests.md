# Affected-test selection

`bun scripts/affected-tests.ts [--list] [--depth <n>] [--direct-from <n>] [--workers <n>] [<git-range>]` runs the
test files a change can break. The factory's `affected` check in `.factory/setup.json` runs it
with `--depth 2 --direct-from 800 --workers 2` against `FETCH_HEAD...HEAD`; `pr-check` runs it with `--depth 3`
and splits the list into eight shards. The script is the only place that decides which tests a
change needs: add a rule here, never in the workflow or in `.factory/setup.json`.

## What is selected

The selection is deterministic: the same tree and the same range always select the same files,
sorted by path.

1. Every changed test file.
2. Tests colocated with a changed module (`foo.ts` → `foo.*.test.ts` in the same folder,
   `tests/` or `__tests__/`).
3. Tests that import a changed module, walking the reverse import graph up to `--depth` levels
   (no `--depth` walks the whole graph).
4. Tests that read a changed file as text by its path (`readFileSync(join(dir, "env.ts"))`, a
   path in a string). The module specifiers the runtime graph leaves out (see below) do not
   count as such a reference, so `import type { X } from "./types.ts"` in a test does not select
   it through this rule either.

Some tests depend on a change without an import that leads to it. `requiredTests` in
`scripts/lib/affected-selection.ts` adds them for every `--depth` and also to a wide change:

5. Tests that scan the repository: every `*.test.ts(x)` in the whole repository, `qa/` included,
   that uses `readdirSync`, `globSync`, `new Glob` or `readdir(`.
6. The two delivery tests (`DELIVERY_TESTS`), which must agree on the same delivery schedule.
   `--list-delivery` prints them; `pr-check` never excuses their failure with a red base.
7. Tests that pin the hash of a changed file: a JSON file that records a SHA-256 together with the
   path of the changed file (from the repository root or from the folder of the JSON file) selects
   every test that reads this JSON file by its path. Example: `apps/engine/.mutation-equivalents.json`
   pins `execution/core/classify.ts` and selects `native-exact-ignored-mutants.test.ts`.

Scan tests under `apps/desktop/` need its own dependencies, so the `affected` check installs them.

## Runtime imports only

The graph walk follows only imports that exist at runtime (`buildAffectedGraph` in
`apps/engine/scripts/audit/import-graph.ts`):

- `import type { X } from "…"`, `import { type X } from "…"` (every binding type-only),
  `export type { X } from "…"` and `import("…").X` type queries do not propagate the selection.
- An import of a declaration file (`.d.ts`, such as the generated engine OpenAPI types) does not
  propagate the selection, because it has no runtime code.
- An import with at least one runtime binding (`import { x, type Y } from "…"`), a side-effect
  import, a dynamic `import()` and a runtime re-export still propagate.

The same rule applies to test files: the text-reference rule (step 4) ignores the specifiers of
type-only imports and re-exports, `import("…")` type queries and imports of `.d.ts` files
(`selectRuntimeAffected` in `apps/engine/scripts/audit/import-graph.ts`). Any other quoted path
in a test, including a `.d.ts` file it reads as text, still selects it.

Type-only dependents stay covered by the `typecheck` check, which compiles every file that uses
the changed types.

## Why `--depth 2`

Shared engine modules (`config/schema.ts`, `conversations/types.ts`, `execution/run/env.ts`)
have thousands of transitive runtime importers. At depth 3 a change to them selects more test
files than a 60-minute factory build can run (about 35 files per minute with 8 workers); depth 2
keeps the direct importers and their importers, which is where a change in behaviour shows first.
Deeper dependents are covered by the nightly full suite (`.github/workflows/full-suite.yml`).

## Wide changes: `--direct-from 800`

A change to shared entry points can select more files at depth 2 than a factory run has time for:
1357 files took 82 minutes, and an acceptance run ends after 120 minutes with all other checks.
From 800 selected files on, the script selects again with depth 1: changed and colocated tests,
direct importers and tests that read a changed file as text. The tests of rules 5 to 7 do not count
towards the 800 and always run. It prints `WIDE <n> affected test
file(s)` on stderr. The nightly full suite covers the rest. For a wide change, open a pull request
from its branch before the merge: `pr-check` runs depth 3 in eight shards and compares failures
with the base commit.

## Why `--workers 2`

A factory job has 12 GB of memory (`resources.jobMemoryMb`), and its `/tmp` with the checkout is a
RAM disk that counts towards it: about 2.3 GB are in use before the first test starts. The
heaviest test files measured, the `calm-copy-*` tests of the Cockpit, take up to 3.6 GB each and
sit next to each other in the sorted list. Two of them fit; with the default of four workers the
kernel killed tests. The number of workers changes only how many tests run at the same time, never
which tests run.

## Docker-only tests

`*.docker.test.ts` files need a Docker daemon. They are skipped, and reported on stderr as
`SKIP <file> (<reason>)` and counted in the summary, when:

- `SKIP_DOCKER=1` is set (Docker is not probed), or
- `docker info` fails, so Docker is not available (factory jobs have no Docker).

Docker is probed at most once, and only when the selection contains a Docker-only test. Every
other selected test still runs.

## Working directory

Each selected test runs from the repository root, except tests under `apps/desktop/`: they run
from `apps/desktop` with a path relative to it (`testInvocation` in
`apps/engine/scripts/audit/import-graph.ts`), so the test preload in `apps/desktop/bunfig.toml`
applies and the desktop render tests load a single copy of React.

## Isolated homes

Each selected file runs in its own `bun test` process through `runIsolatedTestFile`
(`scripts/lib/affected-test-run.ts`), with a fresh temporary `HOME` set when the process starts.
Bun reads `HOME` once at startup, so `os.homedir()` ignores a `HOME` the test preload sets later.
Without a home per process, parallel CLI journeys write the same `~/.subkit/config.json` and
reach each other's engines. The home is removed when the file finishes, also when it fails.

## Coverage floors of changed files

The factory's `coverage` check runs `check-coverage-floor.ts --changed-file-floors` with the changed
source files. It compares each file that has its own floor (the `files` of
`apps/engine/.coverage-floor.json` and the pure mutation targets) with that floor, in a few seconds
per file. The floors of whole subsystems need the full test suite of the subsystem; `pr-check`
(`--changed-files`) and the nightly `quality` workflow check them.
