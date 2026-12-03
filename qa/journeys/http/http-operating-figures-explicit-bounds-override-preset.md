# http-operating-figures-explicit-bounds-override-preset

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Explicit reporting bounds take precedence over a preset supplied in the same request.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Query execution reports with a bearer key and cross-check the contract through an independent session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-report-window-selection`

**Then (acceptance criteria):**

1. Explicit reporting bounds take precedence over a preset supplied in the same request.

Harness: [`qa/exploratory/http-report-window-selection/journey.mjs`](../../../qa/exploratory/http-report-window-selection/journey.mjs)
