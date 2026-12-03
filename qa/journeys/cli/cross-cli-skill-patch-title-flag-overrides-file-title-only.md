# cross-cli-skill-patch-title-flag-overrides-file-title-only

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Combine a patch file with explicit title and verify precedence plus companion field retention.  
**Who:** Skill curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Combine a patch file with explicit title and verify precedence plus companion field retention.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-skill-lifecycle-b`

**Then (acceptance criteria):**

1. An explicit CLI title overrides the file title, while the separate body from the patch file is still saved.

Harness: [`qa/exploratory/cross-cli-skill-lifecycle-b/journey.mjs`](../../../qa/exploratory/cross-cli-skill-lifecycle-b/journey.mjs)
