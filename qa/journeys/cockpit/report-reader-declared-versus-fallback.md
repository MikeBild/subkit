# report-reader-declared-versus-fallback

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Fallback-Bericht nach erneuter Öffnung lesen  
**Who:** Bericht lesendes Mitglied  
**Given:** Isolierter Workspace, freigegebene Workflow-Versionen und synthetische Daten. Keine Aussage zur Maskierung von Zugangsdaten.  
**When:** Ausführungen mit und ohne markiertes Markdown-Feld öffnen und nach Reload per HTTP gegenlesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Markiertes Feld hat Vorrang. Fehlt die Markierung, bleibt der Bericht aus dem benannten Fallback erreichbar.

Harness: [`qa/exploratory/published-run-results/consumption.mjs`](../../../qa/exploratory/published-run-results/consumption.mjs)
