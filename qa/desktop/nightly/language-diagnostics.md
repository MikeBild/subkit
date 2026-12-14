# QA-1 language diagnostic capture

The owner approved an observation-only build on 2026-12-14. The reader and
classifier stay unchanged until a new signed v14.11.2 run supplies real evidence.

`driver.swift` records bounded language-labelled AX elements and their immediate
parents/children, independent of the existing toggle-role selector. It retains
roles, known language labels, selection attribute values/types and the first
missing reader prerequisite. Unknown text is redacted; full window dumps,
profiles, console contents and screenshots are not added to the archive.

`run.py` projects these details for language steps into the language case's
`result.json`. The existing `desktopReceipt` adapter copies that case into the
already uploaded `receipts.json`, beside the release identity. Each observation
has a phase and step index; the first failed step is recorded separately.

Tests replay a driver failure through the real case boundary, check sanitization
and unchanged inconclusive classification, and verify the receipt adapter retains
the diagnostics. Native driver self-tests cover label/value projection; Swift
compilation and actual AX capture require the owner's macOS run.

Delivery parts: (1) push diagnostic capture with green factory checks; owner runs
only desktop-language-persists on signed v14.11.2 and retains the new run as a
separate evidence source; (2) repair the reader from that observation and rerun
native acceptance. No workflow dispatch or remote runner is used by this job.
