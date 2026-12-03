# app-operator-restores-target-deployment-with-preview-continuity

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ein Ziel-Deployment zurückrollen und die parallele Vorschau verfügbar halten  
**Who:** Workspace-Administrator  
**Given:** Signierter Linux-Release, synthetische App-Caller, zwei parallele Deployments und eigener Empfänger. Unabhängige HTTP-, Ledger- und Empfängerbelege.  
**When:** Aktuelle Produktfreigabe widerrufen, gezielt die Produktkonfiguration entfernen, die ursprüngliche Definition aus der CLI-Historie wiederherstellen und erneut freigeben. Vorschau separat prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nur der Ziel-Caller verliert vorübergehend Zugriff. Nach erneuter Freigabe liefert derselbe Caller das Baseline-Ergebnis. Die Vorschau bleibt auf ihrer bisherigen Version funktionsfähig.

Harness: [`qa/exploratory/app-lifecycle/journey.mjs`](../../../qa/exploratory/app-lifecycle/journey.mjs)
