# cross-cli-file-linked-list-excludes-unrelated-files

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Filter the file list by linked source  
**Who:** File catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Compare the filtered CLI file inventory with the selected source and an unrelated file.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-file-catalog-b`

**Then (acceptance criteria):**

1. The linked file is included and the unrelated file is excluded.

Harness: [`qa/exploratory/cross-cli-file-catalog-b/journey.mjs`](../../../qa/exploratory/cross-cli-file-catalog-b/journey.mjs)
