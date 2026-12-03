# cross-cli-knowledge-import-uses-localized-root-heading

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Import a directory without a display name and compare its localized root heading to persisted HTTP metadata.  
**Who:** Knowledge curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Import a directory without a display name and compare its localized root heading to persisted HTTP metadata.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-knowledge-cli-b`

**Then (acceptance criteria):**

1. With no name override, the root Markdown heading becomes the exact localized source name.

Harness: [`qa/exploratory/cross-knowledge-cli-b/journey.mjs`](../../../qa/exploratory/cross-knowledge-cli-b/journey.mjs)
