# usage-disclose-unpriced-model

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Unbepreiste Nutzung als solche erkennen  
**Who:** Nutzungsprüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Bepreistes und unbepreistes Modell im selben Fenster abrufen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `finance-operating`

**Then (acceptance criteria):**

1. Unbepreiste Tokens zählen weiter und die Kostensumme wird als Untergrenze angezeigt.

Harness: [`qa/finance/operating/journey.mjs`](../../../qa/finance/operating/journey.mjs)
