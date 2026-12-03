# app-user-reads-own-daily-allowance-and-reset

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** See in the app how much of today's allowance is left and when it renews, before and after asking the assistant.  
**Who:** Signed-in app end user (native app or portal of the app operator)  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** The app reads GET /v1/budget with the user's own bearer token, runs the product's assistant workflow once (POST /v1/executions with only {workflow_id, idempotency_key, async, input}), reads GET /v1/budget again; a second signed-in user of the same app reads its own budget.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-app-user-reads-own-daily-allowance-and-reset`

**Then (acceptance criteria):**

1. GET /v1/budget returns {usedToday, dailyLimit, day, resetsAt} for the product's assistant workflow." "It then reserves one unit per caller and local day" "On success SubKit commits the unit if commit_when is true." "A successful run's sensitive result contains usage: {usedToday, dailyLimit}.
