# package-workflow-rebind-and-run-after-review

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Importierten Workflow mit eigenem Zugang freigeben und im Ziel ausführen  
**Who:** Quell- und Zieloperator  
**Given:** Getrennte Release-Workspaces, Datenbanken und Zugangsdaten. Nur synthetische Dispatches an begrenzte Loopback-Empfänger.  
**When:** Connector im Ziel neu binden, im Browser ohne Sofortstart aktivieren und einmal freigegeben ausführen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nur der Ziel-Workflow sendet einmal an den Ziel-Empfänger mit dem Ziel-Zugang. Die Quellversion bleibt unverändert.

Harness: [`qa/exploratory/package-credential-handoff/journey.mjs`](../../../qa/exploratory/package-credential-handoff/journey.mjs)
