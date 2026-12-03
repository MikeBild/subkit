# cross-cli-skill-history-json-keeps-newest-first-audit-identities

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile individual audited revisions and their newest-first order between CLI and HTTP.  
**Who:** Skill curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reconcile individual audited revisions and their newest-first order between CLI and HTTP.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-skill-lifecycle-b`

**Then (acceptance criteria):**

1. After three edits the JSON history presents the same audit identities in newest-first order as independent HTTP.

Harness: [`qa/exploratory/cross-cli-skill-lifecycle-b/journey.mjs`](../../../qa/exploratory/cross-cli-skill-lifecycle-b/journey.mjs)
