# Design: QA-14486 Automate cli journeys

Scope per the binding answer on #1649 (option 1): journeys 1, 3 and 4 become automated;
`cli-reopen-transformed-business-output` stays `spec-only` and AC-2 is out of this issue until
#597 gets a concrete criterion.

## Components

New, all under `qa/` (no product code):

- `qa/cli/qa14486/local.sh`: launcher suite. Copy of the QA-14492 prerequisite path
  (`qa/cli/qa14492/local.sh`): release pin, external PostgreSQL / object storage readiness or exit
  `77` with a blocked receipt, server-mode Engine with the mock provider, signed CLI, Engine-log
  check through `qa/mcp/qa5/verify.py`.
- `qa/cli/qa14486/journey.mjs`: imperative shell. Bootstraps the Engine, gives the owner a key
  for the CLI, invites a separate administrator as the independent HTTP reader, and offers ports.
  The CLI talks through a recording loopback proxy that can cut live execution streams.
- `qa/cli/qa14486/cases.mjs`: `exercise(index, ports)` (I/O only through ports, records an
  observation) and `judge(index, observation)` (pure verdict against the catalog criterion).
- `qa/journeys/catalog.json`: suite `launcher-qa14486-cli`, the three journeys `automated`.
- `qa/runner/qa14486.test.mjs`, `qa/runner/qa14486-prerequisites.test.ts`.

Reused: `qa/lib/launcher.sh`, `qa/release-pin.sh`, `qa/lib/workspace-egress.mjs`, the QA-14473
readiness probes, `qa/mcp/qa5/verify.py`, `selectedCases` from `qa/runner/core/plan.ts`. The case
logic follows the earlier receipt harnesses `qa/cli/workflow-operations/resume-and-names.mjs`
and `qa/cli/package27/round3.mjs` that the catalog names as sources.

## Ports (fake in `qa14486.test.mjs` with an in-memory Engine)

- `cli(args)`: signed CLI as the owner through the proxy → `{exit, stdout, stderr, calls}`.
- `spawnCli(args)` → `{done: Promise<run>}`: a CLI process that keeps running (`--follow`).
- `cutStreams()`: destroys only the CLI's open `/v1/executions/:id/stream` responses; the Engine
  connection of the proxy is closed with it, nothing else is touched. Answers how many were cut.
- `request(path, {as, method, body})`: HTTP as `owner` or the invited `reader`.
- `bytes(path, {as})`: raw HTTP body → `{status, size, sha256}`.
- `session(path, …)`: owner's Cockpit session for the human execution approval.
- `receiver`: loopback connector target; `/hold` stays open until `receiver.release()`.
- `until(read, accept)`, `file(name, content)`, `digest(content)`, `execution(id)`.

## Cases and verdicts

1. `cli-reopen-observation-after-disconnected-workflow-follow`: saved workflow
   transform → request `/hold` → transform. `workflows run <id> --follow` through the proxy; when
   the receiver holds and the reader sees the execution `running`, cut the stream, wait for the
   CLI to exit, release the hold, `executions tail <original id>` in a fresh process. Pass when
   the first follower exited nonzero without a terminal event, the reader sees the original
   execution `succeeded`, the tail exits 0 with exactly one `execution.succeeded` event, and the
   reader lists exactly one execution for the workflow.
2. `cli-replace-file-at-inline-byte-cap-preserving-history`: `files upload` original bytes,
   `files replace <id>` with exactly 5,242,880 synthetic bytes. Pass when the replace exits 0 on
   the same id, the reader's versions are `[2 current, 1 not current]`, current content has the
   replacement size and SHA-256, version 1 content has the original size and SHA-256.
3. `cli-resave-identical-workflow-definition-without-version-rotation`: create a workflow, then
   `workflows update <id> --file` with the identical definition, then with a changed transform.
   Pass when both updates exit 0 on the same id, the reader's history after the identical save
   equals the history before it, and after the change has exactly one more, newer version with a
   different checksum above the unchanged earlier entries.

## Test plan (`qa/runner/qa14486.test.mjs`)

- AC-1/AC-3/AC-4/AC-5: each id is `automated` in `launcher-qa14486-cli`, criteria unchanged,
  `selectedCases(..., [id])` selects it; journey text is English.
- AC-2 scope: `cli-reopen-transformed-business-output` stays `spec-only` without a suite.
- Per case: the correct behaviour passes; each violation of the criterion fails with the observed
  behaviour (cancelled execution, tail without terminal event, duplicate execution, truncated or
  refused 5 MiB replace, new id, lost history, rotated version on identical save, zero or two new
  versions on a change).
- Edge: `qa14486-prerequisites.test.ts` runs the real `local.sh` prerequisite path: missing
  storage or PostgreSQL exits 77 with blocked verdicts.

## Decisions

- One launcher suite per issue (QA-14492 pattern) instead of extending the old receipt harnesses,
  which need Docker Compose and a browser.
- The stream is cut in the proxy, not by killing the CLI, so only the transport is lost.
- Execution id comes from the CLI's own `queued` line; the reader's listing confirms it.
