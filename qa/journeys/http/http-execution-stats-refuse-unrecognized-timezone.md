# http-execution-stats-refuse-unrecognized-timezone

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Execution statistics refuse an unrecognized time zone and accept a corrected IANA identifier.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Query execution reports with a bearer key and cross-check the contract through an independent session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-report-window-selection`

**Then (acceptance criteria):**

1. Execution statistics refuse an unrecognized time zone and accept a corrected IANA identifier.

Harness: [`qa/exploratory/http-report-window-selection/journey.mjs`](../../../qa/exploratory/http-report-window-selection/journey.mjs)
