# QA-14 design

All changes stay under qa/ as required by the approved scope. Reuse the signed
subject launcher (qa/lib/launcher.sh), MCP Client and QA-5 receipt log verifier.
Add qa/mcp/qa14 with one selectable launcher suite and three exercises. The
catalog feeds core/plan.ts selectedCases and adapters/suite.ts supplies QA_ONLY.
Each exercise seeds its own category and reads through independent HTTP and MCP
member credentials. Existing exploratory journeys supply the documented HTTP
query and MCP response shapes; their criteria supply expectations.

exercise(index, {request, mcp}) performs I/O and records observations;
judge(index, actual) is a pure verdict function. HTTP supports an explicit raw
response for the expected invalid-filter rejection. Unexpected errors fail;
unavailable infrastructure blocks. Receipts retain expected/actual and principals.
The launcher owns isolation, release identity, startup and teardown.

Tests exercise all three cases through injected boundary ports, including wrong
rejection, lost membership, case-sensitive ordering, wrong totals and unrelated
MCP identities. Planner tests cover individual selection (AC-4). Run each ID on
main with the job services, runner tests, generated specs and all factory checks.
Keep generated text English. No product fixes or new dependencies.

Validation uses separate run output directories: the runner's default directory
is reusable state and parallel invocations can overwrite its subject/evidence.
The factory PostgreSQL and S3 bindings let these launcher cases execute locally.

## Acceptance round 1: unavailable object storage

The server launcher chooses external storage whenever an endpoint is present,
so validate its required bucket, access key and secret before release/startup.
Without an endpoint, require working Docker Compose. Keep the optional region
default and the existing PostgreSQL guard. Emit one blocked attempt per selected
ID and exit 77 before database or bucket setup. Regression tests run local.sh
with startup boundaries replaced; live runner checks verify receipts and cleanup
with each binding absent independently. No shared launcher or product behavior
changes.

## Acceptance round 2: configured storage outage

Probe the configured external bucket with a read-only S3 list before release,
DB reset or storage reset. A refused connection, inaccessible bucket or bounded
readiness timeout writes the existing dependency-specific blocked receipt and
exits 77, with no resources started. Compose selection is unchanged. Keep this
check within QA-14; do not catch journey assertions or product failures. Tests
execute the real S3 probe against a refused loopback connection for every selected
ID and the whole suite, while existing tests retain missing-setting coverage.

## Review change: configured PostgreSQL outage

Before any launcher resource starts, run database-ready.mjs for an explicit
QA_EXTERNAL_DATABASE_URL. Use Bun.SQL with the same URL, max:1 and prepare:false
as qa/lib/reset-database.mjs, issuing only SELECT 1. Bound the entire probe to
10 seconds. Only connection/query readiness failure returns 77; other helper
failures retain their exit status. Never print connection data or caught errors.
local.sh writes a fresh dependency-specific blocked attempt for each selected ID.
Do not wrap reset, startup or product execution. Shared reset remains unchanged.
Tests cover each selection and suite, refused connections, stale passed receipts,
a stalled connection deadline, missing settings and storage refusal. Real runner
checks use fresh output directories and retain old passed runs as stale controls.

For the requested stale-pass control, QA-14 archives an existing result.json in
the same evidence directory with a unique result.previous.*.json name before
launcher begin. The shared launcher's no-existing-receipt guard remains intact;
the current invocation must write its own receipt. Prior evidence is retained.
