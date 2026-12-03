# curator-rereviews-changed-intake-skill-proposal

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Veraltete Skill-Prüfung mit neuer Quellrevision fortsetzen  
**Who:** Skill-Kurator  
**Given:** Explizite synthetische API-Vorschläge, echte Cockpit-Entscheidung, frische Mitgliedssitzung. Kein LLM-Authoring.  
**When:** Quelle nach Öffnen ändern, alten Vorschlag bestätigen und aktuelle Revision erneut prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Veraltete Freigabe veröffentlicht nichts und die erneute Prüfung kann die korrigierte Fassung freigeben.

Harness: [`qa/exploratory/intake-skill-replacement/journey.mjs`](../../../qa/exploratory/intake-skill-replacement/journey.mjs)
