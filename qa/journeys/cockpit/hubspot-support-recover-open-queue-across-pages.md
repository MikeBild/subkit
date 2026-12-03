# hubspot-support-recover-open-queue-across-pages

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Offene Supporttickets über mehrere Seiten finden  
**Who:** Vertrieb und Support  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Stock-Listenrezept ausführen und die offenen Ticket-IDs unabhängig lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `hubspot-recipes`

**Then (acceptance criteria):**

1. Offene Ziele aus beiden Seiten finden und Ticketdaten unverändert lassen.

Harness: [`qa/exploratory/recipes-hubspot/journey.mjs`](../../../qa/exploratory/recipes-hubspot/journey.mjs)
