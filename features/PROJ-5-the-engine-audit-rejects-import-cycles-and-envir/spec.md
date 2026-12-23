# PROJ-5: The engine audit rejects import cycles and environment reads outside the config layer

## Context
- `apps/engine/scripts/audit-invariants.ts` has checks for route and internal layering (`:130`, `:198`), AI SDK and JSONata locality, tenant filters, file size, a single audit-log writer and others. Exceptions live in `apps/engine/scripts/audit/allowlists/*.txt`.
- The only environment check is `checkEngineHomedirAbsence` (`:536`), which covers `homedir()` and `process.env.HOME`.
- There is no cycle check, and no dependency-cruiser or madge in the repo.
- Today `process.env`/`Bun.env` reads in `apps/engine/src` sit only in `src/env.ts` and the test helpers.

Target: Principles

## User stories
- As a maintainer, I want the audit to fail on a new import cycle, so that subsystems stay loadable in isolation and tests stay cheap.
- As a maintainer, I want the audit to fail on an environment read outside the config layer, so that configuration stays in one validated place.

## Acceptance criteria
- AC-1: A new check finds strongly connected components in the runtime import graph of `apps/engine/src`. Type-only imports (`import type`, `export type`) are ignored. Dynamic `import()` counts. Proof: a fixture with a two-file cycle fails the check, and the same fixture with `import type` passes.
- AC-2: The check reports every cycle as the list of files in import order.
- AC-3: Cycles that exist today go into a new allowlist `scripts/audit/allowlists/import-cycles.txt`, one cycle per line. A test makes sure the allowlist can only shrink (same pattern as the existing budget lists).
- AC-4: A second check fails on any read of the process environment in `apps/engine/src` outside `src/env.ts`, `src/config/` and test files. It catches `process.env.X`, `process.env[...]`, destructuring from `process.env`, `Bun.env`, `globalThis.process.env`, and `env` imported from the built-in `process` module under either of its import names. Proof: one fixture line per form, each fails the check.
- AC-5: Both checks parse the TypeScript syntax tree; they do not use regular expressions on source text.
- AC-6: `bun run audit` stays under its current runtime plus 5 s on CI.

## Edge cases
- Re-exports through `index.ts` barrels that close a cycle: they count as imports.
- Build scripts under `apps/engine/scripts/` are outside the scope of both checks.

## Out of scope
- Other apps and packages (`apps/cockpit`, `apps/desktop`, `apps/subkit`, `packages/*`).
- Vendor SDK locality, which `vendor-sdk-imports.txt` already covers.

## Decisions
- One allowlist for cycles that only shrinks, so the check can land without first breaking every existing cycle.

## Open questions
- None.
