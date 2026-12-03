# cross-cli-skill-concurrent-cli-and-http-edits-preserve-disjoint-fields

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Edit independent skill fields through CLI and HTTP at the same time and verify the saved combination.  
**Who:** Skill curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Edit independent skill fields through CLI and HTTP at the same time and verify the saved combination.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-skill-lifecycle-b`

**Then (acceptance criteria):**

1. Independent partial skill edits through CLI and HTTP both persist on the same record.

Harness: [`qa/exploratory/cross-cli-skill-lifecycle-b/journey.mjs`](../../../qa/exploratory/cross-cli-skill-lifecycle-b/journey.mjs)
