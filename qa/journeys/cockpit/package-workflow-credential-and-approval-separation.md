# package-workflow-credential-and-approval-separation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Workflow-Paket ohne Zugang und Freigabe an anderen Workspace übergeben  
**Who:** Quell- und Zieloperator  
**Given:** Getrennte Release-Workspaces, Datenbanken und Zugangsdaten. Nur synthetische Dispatches an begrenzte Loopback-Empfänger.  
**When:** Gefiltertes ZIP erstellen, im getrennten Ziel importieren, Zugang, Freigabe, aktive Version und Startversuch unabhängig prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Paket überträgt Workflow und Connector-Struktur. Das Ziel braucht eigene Zugangsdaten und Freigabe, bevor ein Dispatch möglich ist.

Harness: [`qa/exploratory/package-credential-handoff/journey.mjs`](../../../qa/exploratory/package-credential-handoff/journey.mjs)
