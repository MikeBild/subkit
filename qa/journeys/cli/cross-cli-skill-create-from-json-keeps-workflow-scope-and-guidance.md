# cross-cli-skill-create-from-json-keeps-workflow-scope-and-guidance

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Create a scoped skill from a local JSON file with localized guidance and reopen it using HTTP.  
**Who:** Skill curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Create a scoped skill from a local JSON file with localized guidance and reopen it using HTTP.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-skill-lifecycle-b`

**Then (acceptance criteria):**

1. Creating from a JSON file retains workflow scope and the exact localized guidance persisted by the Engine.

Harness: [`qa/exploratory/cross-cli-skill-lifecycle-b/journey.mjs`](../../../qa/exploratory/cross-cli-skill-lifecycle-b/journey.mjs)
