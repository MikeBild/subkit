# app-user-gets-unit-refunded-after-failed-run-and-asks-again

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** When the assistant fails before anything billable succeeded, keep the day's allowance and ask again the same day.  
**Who:** Signed-in app end user (native app or portal of the app operator)  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** With a daily limit of 1, user A asks with an input that makes the workflow fail (unit u1); the app reads the failed run with GET /v1/executions/{id} and the budget with GET /v1/budget; A asks the same unit again with a new idempotency_key and the app reads the budget again.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-app-user-gets-unit-refunded-after-failed-run-and-asks-again`

**Then (acceptance criteria):**

1. A failed, aborted or timed-out run gets the unit refunded only under three conditions: no billable request was sent, no billable step succeeded, and no other run of the unit is active." "GET /v1/executions/{id} also returns execution_id and error: {code} for failed or timed-out runs." "A successful run's sensitive result contains usage: {usedToday, dailyLimit}.
