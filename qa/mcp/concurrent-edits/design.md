# QA-6 design

All deliverables stay under qa/ as required by the approved scope.

Reuse qa/lib/launcher.sh for signed subjects, isolated Compose or job database/storage,
server-mode Engine startup and verified cleanup. A dedicated launcher executes only
integration-connector-disjoint-concurrent-edits-survive. The runner's
adapters/suite.ts constructs its reservation; core/plan.ts selectedCases selects
catalog automated and known-failing cases for nightly and targeted execution.

The journey bootstraps two synthetic authorized users, verifies their identities,
creates one connector, then concurrently PATCHes name and description with separate
keys. Fresh detail reads use Engine HTTP and the existing Streamable HTTP MCP Client.
Record both edit responses and both reads before judging; never retry conflicts.
A pure evaluate(observed, expected) returns passed/failed, requiring successful edits
and both matching readbacks. Observation orchestration is injected in tests to prove
both edits start before either completes and reads occur only after both settle.

AC-1 tests cover success, 409, lost fields, disagreement and missing readbacks.
AC-2 tests exercise real catalog selection. Run the targeted CLI against current main,
then all factory checks. No browser change. No new dependencies. Preserve any product
defect as known-failing, including its response evidence.

Acceptance rework: the name/description-only predicate allowed unsent metadata
changes to pass. Retain the synthetic fixture as the baseline in the receipt and
compare its slug, driver, auth type, environment and base URL in both detail reads,
alongside the revised name and description. Keep PATCH bodies partial. Compare
explicit fixture fields, excluding server-managed timestamps and health state.
Regression tests cover each unsent field in HTTP and both MCP envelope formats;
a controlled live description PATCH adds an unintended base URL to prove failure.
