# api-caller-keeps-unicode-idempotency-key-at-openapi-length-limit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Submit and replay a Unicode idempotency key at the OpenAPI length limit  
**Who:** Public Execution API caller  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** With an authorized caller and a saved active read-only workflow, check idempotency_key.maxLength in the published OpenAPI 3.1 schema. Launch with 199 ASCII characters followed by é and repeat the request. Launch with 199 ASCII characters followed by 🚚 and compare the response. Use a second authorized reader to inspect execution history.  
**Read back through:** Public Execution HTTP API  
**Status:** automated · suite `launcher-api-caller-keeps-unicode-idempotency-key-at-openapi-length-limit`

**Then (acceptance criteria):**

1. The documented maxLength of 200 accepts a 200-code-point JSON key and permits replay of exactly the same execution. A 201-code-point key is rejected without a stored execution.

Harness: [`qa/exploratory/operator-idempotency-unicode/journey.mjs`](../../../qa/exploratory/operator-idempotency-unicode/journey.mjs)
