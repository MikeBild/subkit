# http-usage-report-default-and-explicit-traffic-classes

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A default report identifies organic traffic, and an explicit filter identifies the selected synthetic and internal classes.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Query execution reports with a bearer key and cross-check the contract through an independent session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-usage-report-validation`

**Then (acceptance criteria):**

1. A default report identifies organic traffic, and an explicit filter identifies the selected synthetic and internal classes.

Harness: [`qa/exploratory/http-usage-report-validation/journey.mjs`](../../../qa/exploratory/http-usage-report-validation/journey.mjs)
