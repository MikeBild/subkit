# half-even-reconcile-mixed-statement

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Decide a statement with half-even rounding for amounts and credits  
**Who:** Finance auditor and terminal operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Round five line items separately, compare two statements and read the stored approval decision.  
**Read back through:** Approved workflow and independent result readback  
**Status:** automated · suite `launcher-qa14518-http`

**Then (acceptance criteria):**

1. Half-even rounding yields 24.44. The matching statement is approved; 24.43 stays open for review with a difference of 0.01.

Harness: [`qa/http-journeys/qa14518/cases.mjs`](../../../qa/http-journeys/qa14518/cases.mjs)
