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

Acceptance rework: derive the baseline from the created connector, including
server-defaulted category, DSN, config, operator quirks and template binding metadata
(UpdateConnectorSchema in apps/engine/src/connectors/types.ts). Preserve identity,
slug, driver, environment and enablement too. Deep-compare JSON objects in both
read channels; record per-channel field differences, creation response and request.
Exclude runtime health, timestamps and description provenance (the requested
human description may change it). Keep PATCH bodies partial. Regression tests
cover defaulted and nested fields in both MCP envelopes and HTTP; live controlled
category and base URL writes must fail while an unmodified run passes.
