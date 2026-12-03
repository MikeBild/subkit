# cross-cli-knowledge-import-keeps-workflow-binding

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen a workflow-scoped import and verify the selected workflow reference.  
**Who:** Knowledge curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reopen a workflow-scoped import and verify the selected workflow reference.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-knowledge-cli-b`

**Then (acceptance criteria):**

1. Importing under a selected workflow saves the correct workflow ID rather than exposing the bundle as global.

Harness: [`qa/exploratory/cross-knowledge-cli-b/journey.mjs`](../../../qa/exploratory/cross-knowledge-cli-b/journey.mjs)
