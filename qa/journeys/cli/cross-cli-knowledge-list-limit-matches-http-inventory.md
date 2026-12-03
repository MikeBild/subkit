# cross-cli-knowledge-list-limit-matches-http-inventory

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read a bounded CLI list and reconcile the selected results with an independent HTTP catalog.  
**Who:** Knowledge curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read a bounded CLI list and reconcile the selected results with an independent HTTP catalog.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-knowledge-cli-b`

**Then (acceptance criteria):**

1. A CLI list with limit two emits only the same two sources returned by a separate bounded HTTP call.

Harness: [`qa/exploratory/cross-knowledge-cli-b/journey.mjs`](../../../qa/exploratory/cross-knowledge-cli-b/journey.mjs)
