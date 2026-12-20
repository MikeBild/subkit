# api-caller-reuses-budgeted-unit-after-cancellation-request

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reuse a budgeted unit immediately after cancellation  
**Who:** Public API caller with a configured caller budget  
**Given:** Managed Cloud, signed Linux Engine, synthetic OIDC user and an independent HTTP provider with a gated original request.  
**When:** Keep the original provider response withheld, verify a second key receives 409, request cancellation, and submit a fresh key for the same unit while the old receipt is still withheld.  
**Read back through:** Public execution HTTP API and independent gated HTTP provider  
**Status:** automated · suite `http-operator-caller-unit-after-cancel`

**Then (acceptance criteria):**

1. A different key receives HTTP 409 turn_busy until the caller requests cancellation. The same unit accepts a fresh key after cancellation is requested, even while the former upstream response is withheld.

Harness: [`qa/exploratory/operator-caller-unit-after-cancel/journey.mjs`](../../../qa/exploratory/operator-caller-unit-after-cancel/journey.mjs)
