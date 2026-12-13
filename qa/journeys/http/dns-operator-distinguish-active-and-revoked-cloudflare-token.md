# dns-operator-distinguish-active-and-revoked-cloudflare-token

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Verify an accepted Cloudflare token, then prove a token rejected by the controlled destination cannot produce an active-token result.  
**Who:** DNS operator  
**Given:** Signed standalone Linux Engine in local workspace mode on Managed Cloud, isolated release Compose PostgreSQL, filesystem object storage and loopback synthetic receiver.  
**When:** Run the same published Verify API token workflow with an active and a revoked synthetic credential in separate connector bindings.  
**Read back through:** HTTP with a signed local workspace session for activation  
**Status:** automated · suite `launcher-recipe-cloudflare-token`

**Then (acceptance criteria):**

1. The active token produces an active status. The rejected token receives the provider error and cannot produce an active result.

Harness: [`qa/exploratory/package18-recipes/journey.mjs`](../../../qa/exploratory/package18-recipes/journey.mjs)
