# report-reader-confidential-success-suppressed

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Vertraulichen Lauf erfolgreich abschließen ohne Bericht zu speichern  
**Who:** Bericht lesendes Mitglied  
**Given:** Isolierter Workspace, freigegebene Workflow-Versionen und synthetische Daten. Keine Aussage zur Maskierung von Zugangsdaten.  
**When:** Standardlauf und vertraulichen Lauf mit vergleichbarer Ausgabe ausführen und nach Reload per HTTP prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der Standardlauf speichert Markdown. Der vertrauliche Lauf ist erfolgreich und speichert keinen Bericht.

Harness: [`qa/exploratory/published-run-results/consumption.mjs`](../../../qa/exploratory/published-run-results/consumption.mjs)
