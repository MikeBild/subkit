# skill-candidate-accept-runtime-generated-proposal

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aus realer Connector-Prüfung entstandenen Skill-Kandidaten übernehmen  
**Who:** Skill-Kurator  
**Given:** Isolierte MCP-Connectoren mit kompatiblem Offline-Modell. Kandidaten vom Release-Engine erzeugt; keine gesäten Kandidaten. Bulk und erneutes Auftreten außerhalb.  
**When:** Synthetischen MCP-Connector im Cockpit-Chat einrichten und prüfen; erzeugten Cedar-Kandidaten öffnen, annehmen und Katalog neu laden.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Engine erzeugt den Kandidaten aus dem erkannten Manifest. Annahme erzeugt genau einen aktiven Skill für diesen Kandidaten.

Harness: [`qa/exploratory/skill-candidate-decisions/journey.mjs`](../../../qa/exploratory/skill-candidate-decisions/journey.mjs)
