# http-workspace-language-preserves-other-settings

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Changing the workspace language to the other supported setting preserves timezone and display name. An unsupported language is rejected.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Save a supported setting, read it independently, and submit an invalid replacement.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-workspace-locale`

**Then (acceptance criteria):**

1. Changing the workspace language to the other supported setting preserves timezone and display name. An unsupported language is rejected.

Harness: [`qa/exploratory/http-workspace-locale/journey.mjs`](../../../qa/exploratory/http-workspace-locale/journey.mjs)
