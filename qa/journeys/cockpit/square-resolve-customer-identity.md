# square-resolve-customer-identity

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Kunden unter doppelten Nachnamen eindeutig wählen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Kundenliste mit zwei Reeds öffnen und per exakter E-Mail zuordnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Kunden-ID entspricht exakt dem ausgewählten E-Mail-Kontakt.

Harness: [`qa/exploratory/recipes-square/merchant.mjs`](../../../qa/exploratory/recipes-square/merchant.mjs)
