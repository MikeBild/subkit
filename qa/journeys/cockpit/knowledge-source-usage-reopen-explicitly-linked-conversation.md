# knowledge-source-usage-reopen-explicitly-linked-conversation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Über Usage der richtigen Wissensquelle zum verknüpften Gespräch gelangen  
**Who:** Knowledge-Mitglied  
**Given:** Zwei synthetische Quellreferenzen und echte Release-Cockpit-Threads mit Offline-Modell. Explizite Referenz gemessen; Skill- und automatisch abgeleitete Bezüge außerhalb.  
**When:** Zwei getrennte Gespräche mit expliziter Quellreferenz erzeugen und den Usage-Link der nördlichen Quelle öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Usage und unabhängig gefilterte HTTP-Liste zeigen genau das zur Quelle gehörende Gespräch und öffnen dessen gespeicherten Verlauf.

Harness: [`qa/exploratory/knowledge-usage/journey.mjs`](../../../qa/exploratory/knowledge-usage/journey.mjs)
