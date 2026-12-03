# skill-candidate-discard-runtime-generated-proposal

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aus realer Connector-Prüfung entstandenen Skill-Kandidaten verwerfen  
**Who:** Skill-Kurator  
**Given:** Isolierte MCP-Connectoren mit kompatiblem Offline-Modell. Kandidaten vom Release-Engine erzeugt; keine gesäten Kandidaten. Bulk und erneutes Auftreten außerhalb.  
**When:** Erzeugten Birch-Kandidaten mit Connector-Umfang und Tool-Beschreibungen öffnen, Verwerfen bestätigen und neu abrufen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Explizites Verwerfen markiert den Kandidaten als abgelehnt und installiert keinen Skill.

Harness: [`qa/exploratory/skill-candidate-decisions/journey.mjs`](../../../qa/exploratory/skill-candidate-decisions/journey.mjs)
