# app-retries-live-after-held-preparation-is-refused

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The app recovers when it asked for a held preview: the preview is refused and the same request without hold_writes runs live.  
**Who:** Signed-in app end user (native app or portal of the app operator)  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** With a verified ES256 token of the chapter's provider the app sends POST /v1/executions with {workflow_id, idempotency_key, async, input, hold_writes: true}, then the same request with a new idempotency key and without hold_writes; the Engine log is checked independently.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-app-retries-live-after-held-preparation-is-refused`

**Then (acceptance criteria):**

1. The run then does not start as a held preparation, meaning a preview with writes held back. hold_writes: true answers 403 product_preparation_forbidden." "Runs of a product principal verified through oidc_bearer are always live." (What a product caller may do)
