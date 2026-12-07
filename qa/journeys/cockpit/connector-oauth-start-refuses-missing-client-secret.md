# connector-oauth-start-refuses-missing-client-secret

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Learn why a connector cannot sign in before leaving SubKit  
**Who:** Workspace owner  
**Given:** SubKit Cloud or a fresh SubKit with the mock LLM, signed in to the Cockpit as workspace owner. An OAuth connector configured as a confidential client without PKCE and without a stored client secret.  
**When:** Press “Sign in again” on the connector or on its chat card.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The user stays in SubKit and sees the missing client secret named in plain words
2. No request reaches the provider and no OAuth state is stored
3. After the secret is stored the same button starts the provider sign-in
