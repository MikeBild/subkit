# QA-14492 design

All changes stay under `qa/` (plus this design note and the German-text budget that
`.factory/rules.md` asks to lower), as the spec requires. One launcher suite `launcher-qa14492-cli`
in `qa/journeys/catalog.json`, harness in `qa/cli/qa14492/`, following the QA-14477 cli launcher.
The older harnesses the catalog pointed at (`qa/cli/lifecycle/journey.mjs`,
`qa/cli/profile-boundaries.py`, `qa/cli/workflow-operations/journey.mjs`) need Docker Compose or
`pexpect` and stay as they are for their other journeys.

- `local.sh`: the QA-14477 launcher shell (PostgreSQL and object-storage readiness probes, exit 77
  with a blocked receipt per selected journey, `qa_launcher_prepare_cli` for the signed CLI). Release
  pin, isolation and teardown stay with `qa/lib/launcher.sh`; `qa/mcp/qa5/verify.py` checks the
  Engine request log, including that every execution in the window is claimed.
- `journey.mjs`: bootstraps a server-mode Engine; the owner uses the CLI behind a recording proxy; a
  separately invited administrator is the independent HTTP reader. It also provides a persistent
  keep-alive poller that reports socket identity and reuse, isolated simulated engines, an isolated
  CLI with only a temporary HOME, a loopback multipart receiver, and the owner's Cockpit session
  (API-key login form and CSRF token) for the human approval.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)`
  is the pure verdict.

Expectations come from the catalog criteria and the CLI documentation (`apikeys revoke`,
`--profile`, `workflows run --input-file K=<path>`: "Upload a file and substitute its ref into
--input at key K"):

1. Revoke during polling: target and sibling keys issued by the CLI; each polls on its own
   keep-alive connection; after `apikeys revoke` the target's next two reads on the retained socket
   must be 401, the sibling's 200, and the reader's inventory shows target revoked, sibling active.
   Reads after the revoke on a new socket do not count as the connected client.
2. Route one read: two simulated engines record every request. Control read reaches only primary;
   `health --json --profile secondary` only secondary; the next unqualified read only primary.
   The journey's German persona, goal, given and channel are translated to English with the same
   meaning.
3. Local document: binary file (NUL and 0xFF bytes) via `--input-file document=...` plus
   `--input '{"marker":"route-43"}'`; execution succeeded with the marker and a file reference
   (reader), and the receiver's own multipart parse finds the identical bytes in `document` and
   `route-43` in `marker`.

## Live result on main

`bun qa/runner/cli.ts run --target main --only <id>` on the job's PostgreSQL and S3: all three
pass, with no missing or unexpected Engine-log request.

## Tests

- `qa/runner/qa14492.test.mjs`: catalog registration and individual `--only` selection (AC-1..AC-4),
  English journey text, and `exercise` + `judge` against in-memory ports with one fault per criterion
  part (connection caching the revoked key, revoke hitting the sibling, revoke ignored, reads on a
  fresh socket, ignored or sticky `--profile`, split route, marker overwritten, corrupt or text
  document part, non-multipart or missing dispatch, failed execution, dropped file input).
- `qa/runner/qa14492-prerequisites.test.ts`: the real `local.sh` prerequisite path writes a blocked
  receipt and exits 77 without object storage or PostgreSQL (edge case).

## Parts

One part.
