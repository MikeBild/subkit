# QA-5 design

Scope: qa/ plus the owner-authorized removal of the r5 German-text budget entry.

Reuse qa/lib/launcher.sh for signed subject assets, isolated database/storage,
server deployment, runtime identity and teardown. Reuse the MCP Client in
qa/exploratory/mcp-member-task/client.mjs. Register one main-only launcher suite;
qa/runner/core/plan.ts selectedCases and adapters/suite.ts deliver QA_ONLY.
The existing exploratory journeys supply HTTP/MCP response shapes and routes;
the approved spec supplies expectations. No product code changes.

Implement four exercises in cases.mjs with injected HTTP and MCP ports. Assertions
produce failed verdicts with expected/actual observations; unavailable prerequisites
produce blocked receipts. Each exercise reads through both channels. The adapter
creates synthetic identities and separate credentials and writes redacted per-ID
JSON evidence plus a suite receipt. The launcher verifies request logs.

Tests: AC-1 byte identity/metadata separation, AC-2 locked selection and persisted
follow-up, AC-3 full counts despite pagination, AC-4 description-only search and
full detail, AC-5 per-ID planner selection. Inject bad API observations to ensure
criteria cannot silently pass. Run runner tests and generated-spec check; execute
each ID against main and use journeys.yml for Docker-backed CI evidence.

Use a shared launcher instead of copying exploratory scripts that execute extra
journeys. Keep this design under qa/ because the owner forbids other changes
outside qa/ except the single allowlist deletion.

Acceptance rework: validate the closed metadata shape (including nested fields),
both HTTP conversation IDs and the saved excluded title, and exact seeded IDs in
each category. Validate the HTTP search result before using its ID for MCP detail.
Integration HTTP reads use a second synthetic member; MCP retains the first member.
Record both principal IDs in evidence. Note-review credentials intentionally share
one principal because conversations belong to that member. Regression probes cover
inline byte arrays, wrong conversation/title, unrelated and duplicate connector IDs,
and invalid search results. The launcher, selected-case and cleanup contracts stay.

Round 2: reuse the existing sharp dependency to fully decode PNG pixels before
comparing channel bytes. judge is asynchronous and all callers await its verdict.
Validate both logo and icon URL fields as relative branding endpoint references
with theme/size, revision and optional tenant UUID; arbitrary schemes, paths and
payload query parameters fail. Regression fixtures now use a complete valid PNG,
with truncated/corrupt PNG and encoded inline-URL counterexamples.

Review change request: record the pre-save and PUT revisions and require advancement
to the readback revision. Validate the known fixture text exactly, PNG chunk CRCs
and terminal IEND as well as decoded pixels. Compare pre/post message IDs and content;
require distinct note and connector identities. Reject duplicate category summaries.
Read the excluded search comparison through MCP independently of the included detail.
Supply sharp 0.35.5 in qa/package.json and its npm lock so the ordinary Linux
workflow's npm ci --prefix qa works without a root install. Add negative controls
to qa/runner/qa5-contracts.test.mjs and an isolated QA-install import check.

S-3 page reconciliation: after the one-row and distinct fixture checks, require
the visible HTTP row ID to belong to the seeded IDs for its own category. Keep
full summary counts and independent MCP set checks. Exercise-level regressions
cover all three valid fixture rows, an empty row, a foreign ID, and a known ID
with the wrong category through the existing injected HTTP/MCP ports.
