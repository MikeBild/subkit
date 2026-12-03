# knowledge-source-usage-link-retains-identity-after-conversation-rename

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Quellbezogenen Usage-Link nach Gesprächsumbenennung weiterverwenden  
**Who:** Knowledge-Mitglied  
**Given:** Zwei synthetische Quellreferenzen und echte Release-Cockpit-Threads mit Offline-Modell. Explizite Referenz gemessen; Skill- und automatisch abgeleitete Bezüge außerhalb.  
**When:** Das verknüpfte Gespräch im normalen Dialog umbenennen, dann in einer frischen Sitzung den quellenbezogenen Link und die gefilterte API prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der Usage-Eintrag übernimmt den Titelwechsel und verweist weiterhin auf dieselbe Gesprächs-ID mit unverändertem Transkript.

Harness: [`qa/exploratory/knowledge-usage/journey.mjs`](../../../qa/exploratory/knowledge-usage/journey.mjs)
