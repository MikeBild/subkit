# app-user-signs-in-again-after-expired-token

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep using the app after its sign-in has gone stale: a refused expired token must not lock the user out or split their account.  
**Who:** Signed-in app end user (native app or portal of the app operator)  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** The app sends POST /v1/executions with the user's token that expired 120 s ago (clock_tolerance_s is 30), then with a token of the same subject that expired 10 s ago, then signs the user in again and repeats the request with the fresh token; a workspace admin lists the users with a separate key.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-app-user-signs-in-again-after-expired-token`

**Then (acceptance criteria):**

1. SubKit then verifies: ... exp, iat and a sub in UUID format" with "clock_tolerance_s": 30, and "If any check fails, SubKit answers 401 {"code":"unauthorized","error":"unauthorized","message":"invalid bearer token"}." "On a subject's first verified token, SubKit creates a product user.
