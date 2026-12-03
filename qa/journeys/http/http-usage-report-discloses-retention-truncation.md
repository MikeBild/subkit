# http-usage-report-discloses-retention-truncation

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An overlapping report declares its retention-adjusted start in both from and truncated_at.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Query execution reports with a bearer key and cross-check the contract through an independent session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-usage-report-controls`

**Then (acceptance criteria):**

1. An overlapping report declares its retention-adjusted start in both from and truncated_at.

Harness: [`qa/exploratory/http-usage-report-controls/journey.mjs`](../../../qa/exploratory/http-usage-report-controls/journey.mjs)
