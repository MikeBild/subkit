# api-caller-can-distinguish-budget-refund-before-dispatch-from-charge-after-dispatch

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep a charge for a dispatched failure and refund a failure before dispatch  
**Who:** Public API caller with a configured daily budget  
**Given:** Managed Cloud, signed Engine from the runner-selected subject, synthetic OIDC users, disposable PostgreSQL and S3-compatible store, independent HTTP provider.  
**When:** Use one failing workflow with a failure before dispatch and a second failure after a successful independent provider receipt. Reopen usage and history and exercise the quota with a fresh unit and a separate caller.  
**Read back through:** Public executions and budget HTTP API, independent synthetic HTTP provider  
**Status:** automated · suite `http-budget-after-dispatch`

**Then (acceptance criteria):**

1. A failure before billable dispatch refunds the unit. A failure after a billable request is sent retains the charge. A fresh unit at quota receives 429 rate_limited without causing a second dispatch.

Harness: [`qa/exploratory/operator-caller-budget-after-dispatch/journey.mjs`](../../../qa/exploratory/operator-caller-budget-after-dispatch/journey.mjs)
