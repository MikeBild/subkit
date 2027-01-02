# chat-member-renew-personal-rule-and-verify-expiry

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Renew a personal rule in the Cockpit  
**Who:** Workspace member in the browser  
**Given:** Signed Engine and Cockpit, local OIDC test provider, deterministic model and synthetic shift notes.  
**When:** Use Renew in Settings › Rules, then read the expiry after a reload and through the audit independently.  
**Read back through:** Cockpit, HTTP and local receiver  
**Status:** automated · suite `launcher-qa14525-cockpit`

**Then (acceptance criteria):**

1. The manual renewal sets the lifetime of the same rule to 90 days from now.

Harness: [`qa/cockpit/qa14525/journey.mjs`](../../../qa/cockpit/qa14525/journey.mjs)
