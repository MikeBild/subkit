# hubspot-sales-find-existing-homonym-by-exact-email

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find the exact existing customer among same-name HubSpot contacts  
**Who:** CRM operator  
**Given:** Signed managed Cloud Linux Engine and Cockpit, separate synthetic member, local contract fixture with two homonyms. Live HubSpot credentials and indexing are outside the fixture.  
**When:** Run the exact stock search from Cockpit and review the contact returned for the western primary email.  
**Read back through:** Cockpit Chat and run detail with independent receiver state  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The stock search returns only the existing western contact matching the supplied email. The same-name eastern contact is absent from the result and both records are unchanged.

Harness: [`qa/exploratory/hubspot-stock-ui/journey.mjs`](../../../qa/exploratory/hubspot-stock-ui/journey.mjs)
