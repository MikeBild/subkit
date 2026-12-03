# http-usage-report-refuses-fully-expired-interval

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Fully expired data returns a retention error, while a valid interval with no traffic returns a report with zero calls.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Query execution reports with a bearer key and cross-check the contract through an independent session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-usage-report-validation`

**Then (acceptance criteria):**

1. Fully expired data returns a retention error, while a valid interval with no traffic returns a report with zero calls.

Harness: [`qa/exploratory/http-usage-report-validation/journey.mjs`](../../../qa/exploratory/http-usage-report-validation/journey.mjs)
