# review-pending-work-across-actual-overnight-end

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Offene Freigabe am realen Ende der Nachtarbeitszeit prüfen  
**Who:** Mitglied  
**Given:** Echte Uhrzeit, persönliche Zone Asia/Katmandu. Push und Digest-Zustellung unverifiziert.  
**When:** Montagsfenster bis Dienstag 03:36 setzen, Ablauf abwarten und dieselbe Freigabe öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Montagsfenster gilt bis 03:36 am Dienstag. Danach erscheint Ruhezeit, die offene Freigabe bleibt erreichbar.

Harness: [`qa/exploratory/overnight-notifications/journey.mjs`](../../../qa/exploratory/overnight-notifications/journey.mjs)
