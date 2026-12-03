# desktop-http-feedback-invalid-kind-does-not-create-report

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An unsupported feedback kind does not write a report or change a previous report.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An unsupported feedback kind does not write a report or change a previous report.

Harness: [`qa/exploratory/desktop-http-feedback-readback/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-readback/journey.mjs)
