# http-operating-figures-reject-reversed-window-and-recover

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Operating figures reject a reversed interval and accept its corrected explicit bounds.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Query execution reports with a bearer key and cross-check the contract through an independent session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-report-validation`

**Then (acceptance criteria):**

1. Operating figures reject a reversed interval and accept its corrected explicit bounds.

Harness: [`qa/exploratory/http-report-validation/journey.mjs`](../../../qa/exploratory/http-report-validation/journey.mjs)
