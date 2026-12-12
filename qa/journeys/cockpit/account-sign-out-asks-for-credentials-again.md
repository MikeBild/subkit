# account-sign-out-asks-for-credentials-again

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Sign out so that the next person must sign in  
**Who:** Workspace member  
**Given:** SubKit Cloud with account sign-in through the external identity provider, signed in to the Cockpit.  
**When:** Choose “Sign out”, then “Sign in with account” on the signed-out page.  
**Read back through:** Cockpit, identity provider page and browser network  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. After sign-out every Cockpit API call answers 401
2. “Sign in with account” shows the provider's credential form instead of returning straight to the Cockpit
3. Signing in with credentials restores access to the same workspace
