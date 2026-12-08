# connector-oauth-refused-exchange-names-provider-reason

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find out why a provider refused the sign-in  
**Who:** Workspace owner  
**Given:** SubKit with a mock OAuth provider that refuses the token exchange with error and error_description.  
**When:** Complete the provider sign-in so the callback runs, then open the audit entry.  
**Read back through:** Engine HTTP API and engine log  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The audit entry carries reason token_exchange_failed and the provider error
2. Neither the audit entry nor the log contains the authorization code
3. The connector keeps its previous credential and stays marked for sign-in
