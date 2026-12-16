# QA-12 design

All changes stay under qa/ as required by the issue and repository rules.

## Components and edges

A dedicated `qa/cli/setup-category/` receipt suite runs just the two requested
cases. Reuse the signed binary and isolated Compose lifecycle in
`qa/exploratory/installed-cockpit-positive/run.sh`. Keep CLI execution, HTTP,
profile reads and receipt persistence in the adapter; expose case functions
with injected ports for runner tests. Preserve the existing exploratory cases.

## Inputs and triggers

`qa/runner/core/plan.ts` selects catalog suite cases; the runner supplies subject
assets and isolated project/ports described in `qa/runner/README.md`. Register
both currently spec-only catalog entries with the new suite. The shared launcher
verifies signatures and checksums before invoking the new journey adapter.

## Functions and verdicts

`bootstrap(ports)` returns the recovered administrator after checking pending
state, missing profile after refusal, completion and sole intended admin.
`category(ports, admin)` checks the ordinary rename and HTTP readback of the
protected workflow and intake. Assertion failures produce failed receipts with
expected/actual; unavailable infrastructure produces blocked receipts. Missing
Docker produces both blocked rows, teardown evidence and exit 77.

## Tests

AC-1: test bootstrap recovery and rejection/profile/admin-count violations.
AC-2: test ordinary rename and protected category preservation; reject a generic
CLI error as proof of authorization denial.
AC-3: test real catalog selection and the launcher Docker-unavailable receipt;
run both requested --target main commands and all configured checks.
Live signed Compose behavior needs the Docker runner; do not claim product success
from port fixtures. No UI change or browser journey is introduced.

## Decisions

Use one dedicated suite instead of running unrelated exploratory journeys.
Keep design here instead of features/ to respect the explicit qa/-only scope.
