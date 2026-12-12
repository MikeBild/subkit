# Feature specs

SoFaKit builds SubKit from these specs. Each folder `features/<ID>-<slug>/` holds one `spec.md` for one feature, and [`INDEX.md`](INDEX.md) lists every feature with its status. `bun qa/runner/cli.ts features` checks all of them in well under a second; it runs in `bun run verify` (every profile) and as the `specs` check in [`.factory/setup.json`](../.factory/setup.json).

## Format

```markdown
# UI-7: First save of a reviewed workflow completes (F006)

One paragraph with the goal.

Target: Chat; Support from the chat

## User stories

- As a workspace member I want …, so that ….

## Acceptance criteria

- AC-1: The first save of a draft returns 200 on the first attempt. Proof: test apps/engine/src/…/first-save.test.ts#the first save completes

## Edge cases

## Out of scope

## Open questions

- None.
```

- **Heading:** `# <ID>: <feature name>`. Prefixes: `UI` for the chat-first redesign, `QA` for journey automation.
- **Sections:** `User stories`, `Acceptance criteria`, `Edge cases` and `Out of scope` are required. `Smoke after release` is optional. `Open questions` holds `- None.` once the spec is ready.
- **Acceptance criteria:** `- AC-<n>: …`, unique per spec. Each one names one observable result: what the person sees or what the API or CLI returns. A vague word such as “fast” needs a number. One criterion maps to one test.
- **Target:** an optional line after the goal. It names the sections of [`packages/ui/contract/TARGET.md`](../packages/ui/contract/TARGET.md) the feature implements, separated by `;`. Every section of TARGET.md must be named by at least one spec.
- **English only**, no placeholders (`TODO`, `TBD`, a bare `…`, `<role>`).

## Proof

A criterion ends with its proof on the same line:

```text
Proof: test <path>[#<test name>]; story <path>#<Export>; journey <journey id>
```

| Kind | Reference | Checked |
|---|---|---|
| `test` | a `*.test.ts` or `*.test.tsx` file | The file exists; after `#`, the file contains that test name |
| `story` | a `*.stories.tsx` file | The file exists; after `#`, the file exports that story |
| `journey` | an id in `qa/journeys/catalog.json` | The id exists in the catalog; for `In progress`, `Built` and `Done` its status is `automated` |

The text before `Proof:` must name an observable result on its own; a digit or a path in the proof does not count.

## Status

| Status | Meaning | Proofs |
|---|---|---|
| `Roadmap` | Planned, no folder yet | None |
| `Spec ready` | The spec is complete; nothing is built | Optional; a named proof must exist |
| `In progress`, `Built`, `Done` | Work has started or is finished | Every criterion names a proof that exists |

`INDEX.md` has exactly one `Next free ID:` line. It names the next `UI` id, which must be higher than every `UI` id in the table.

## The check

`bun qa/runner/cli.ts features` reports, with the file and the criterion:

1. Every rule of the SoFaKit pre-check: heading, sections, placeholders, user stories, criteria format, vague words, observable results, open questions. The rules mirror `src/domain/factory/spec-tools.ts` in SoFaKit; `qa/runner/core/fixtures/sofakit-spec-rules.json` pins the exact regular expressions.
2. The index: one row per folder, unique ids, allowed statuses, the folder name, the next free id.
3. Traceability: the proofs above.
4. Coverage of every section of TARGET.md.
