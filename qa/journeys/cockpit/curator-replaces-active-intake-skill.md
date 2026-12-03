# curator-replaces-active-intake-skill

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aktiven Intake-Skill durch geprüfte Fassung ersetzen  
**Who:** Skill-Kurator  
**Given:** Explizite synthetische API-Vorschläge, echte Cockpit-Entscheidung, frische Mitgliedssitzung. Kein LLM-Authoring.  
**When:** Ersetzung im Cockpit bestätigen und Quelle sowie neue Briefing-Sicht als Mitglied prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nach Freigabe wird nur die neue Fassung verwendet, ursprüngliche Quelle und Beziehungen bleiben lesbar.

Harness: [`qa/exploratory/intake-skill-replacement/journey.mjs`](../../../qa/exploratory/intake-skill-replacement/journey.mjs)
