# QA-3 design

Scope: only qa/ and the approved audit translation budget. This design lives here
instead of beside the spec because the owner's explicit scope wins.

Reuse qa/lib/launcher.sh for signed Engine/CLI, isolated database and server object
storage, cleanup and subject validation. Add four individually selectable launcher
suites sharing local.sh and journey.mjs. The catalog is the nightly producer;
qa/runner/core/plan.ts selects its cases for both nightly and --only runs.
The launcher reservation identifies the selected case; QA_ONLY narrows execution.

exercise(id, ports) performs HTTP fixture writes, separate-account readbacks and
signed CLI commands. Pure verdict functions compare ordered audit IDs, purpose and
membership, resource counts, and Unicode boundary responses. Tests inject HTTP/CLI
ports and mutate observations. Network/timeouts are blocked; observed contract
violations are failed with expected and actual data. No product fixes.

AC-1: exactly 501 updates plus excluded control; paginated independent HTTP IDs
must equal CLI NDJSON IDs, reporting the first divergent position.
AC-2: Unicode purpose clears, aliases and the original member remain.
AC-3: one workflow/file/intake item independently reopened; HTTP and CLI counts
both equal one per kind and three total, with an excluded sibling category.
AC-4: ASCII 80 control, supplementary-plane 80 accepted and 81 refused; independent
readback after rejection must retain the accepted alias.
AC-5: catalog selection tests and four targeted current-main runs; missing runtime
prerequisites produce blocked receipts. Run all factory checks on the final commit.

Acceptance round 1: retain the existing ports and strengthen observations.
AC-1 requires HTTP page sizes 500/1, an independently read excluded control event,
and exact Unicode resource names in the export as well as ordered IDs.
AC-2 establishes the saved alias before resetting purpose. All CLI readbacks use
the separate reader key; a subprocess integration test observes that credential.
AC-3 checks zero counts for every other documented kind and exact category-filtered
workflow/file/intake inventories, including the sibling's own readback and category.
Adverse port fixtures reproduce each omission before implementation. No identifiers
or routes are removed or renamed, and no product behavior or criteria change.

Acceptance round 2: compare the full multiset of written audit names with HTTP,
then reconcile CLI names in HTTP order. Consume every filtered inventory cursor,
validate reported totals, and retain pages and memberships in the verdict.
Both single-member journeys compare HTTP and CLI against one intake item and zero
other kinds. Tests corrupt both audit channels together, hide extra inventory on
page two (including the sibling category), and substitute kinds in either channel.

Review change request: validate action, resource_type and resource_id against the
written target and control for every HTTP and exported audit event. Pure verdicts
retain the first mismatched field, position, channel and event. Keep ordered ID
and Unicode checks. Retain the 81-code-point response body and require the API's
alias-field string length validation (80 characters), not merely status 400.
Test mutations independently in HTTP, export and control, at the last target row
past the page boundary; reject unrelated validation and missing error details.
Run all four signed journeys separately on the corrected commit.

Missing-ID review: require a nonempty string ID (reject whitespace-only values)
for every HTTP, export and control event before comparison. Retain the channel,
field, event and zero-based position on failure. Exercise fixtures cover valid IDs and missing/empty/non-string IDs in
HTTP only, export only and both at row 501, plus the control readback. Preserve
all uniqueness, order, filter and Unicode checks and four separate signed runs.

Position-diagnostic review: locate the first repeated ID within either ledger,
even when both ordered lists agree. Validate event object shape before any field
access, including the control-exclusion check. Preserve channel and zero-based
position in serialized exercise verdicts. Test duplicates and malformed rows at
positions 1 and 500 in HTTP, export and both; retain existing positive, missing-ID,
filter, Unicode and ordered-uniqueness controls. No public identifiers change.

Mixed-defect review: collect the first failure from each event-channel validator
and ledger reconciliation, then choose the smallest zero-based position. Keep
stable tie precedence (HTTP, export, control, ledger) so malformed rows retain
specific field evidence. Map IDs safely while evaluating the ledger; no malformed
row may throw before arbitration. Test both reported mixed defects through the
exercise and serialized receipt, plus reversed channels and filter/order mixtures.
