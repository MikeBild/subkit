# app-user-runs-product-workflow-with-own-sign-in

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Start the app's assistant workflow with the app's own sign-in, without a SubKit key.  
**Who:** Signed-in app end user (native app or portal of the app operator)  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** The app sends POST /v1/executions with only {workflow_id, idempotency_key, async, input} and Authorization: Bearer <ES256 access token> from the app's issuer; a workspace admin then reads executions and users with a separate API key.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-app-user-runs-product-workflow-with-own-sign-in`

**Then (acceptance criteria):**

1. SubKit claims a token only when it is a compact JWS ... and its iss equals a configured issuer_url." "On a subject's first verified token, SubKit creates a product user. It gets the built-in member role" "POST /v1/executions with a workflow_id and no source runs that saved workflow.
