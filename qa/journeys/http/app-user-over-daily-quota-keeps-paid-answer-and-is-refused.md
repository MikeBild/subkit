# app-user-over-daily-quota-keeps-paid-answer-and-is-refused

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After the day's allowance is used, still get the answer already paid for after a lost response, be refused a new question with the usage, and leave other users of the app unaffected.  
**Who:** Signed-in app end user (native app or portal of the app operator)  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** With a daily limit of 1, user A asks once (unit u1) with the app's bearer token; the app repeats the same request with the same idempotency_key; A asks a new question (unit u2); user B asks (unit u1); the app reads GET /v1/budget for A and B.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-app-user-over-daily-quota-keeps-paid-answer-and-is-refused`

**Then (acceptance criteria):**

1. It then reserves one unit per caller and local day, in the same transaction that creates the execution, and only after the idempotency replay check. A replay therefore never charges." "Refusals create no execution: 429 {"error":"rate-limited","code":"rate_limited","message":"…","usage":{"usedToday":50,"dailyLimit":50}} when the day is used up
