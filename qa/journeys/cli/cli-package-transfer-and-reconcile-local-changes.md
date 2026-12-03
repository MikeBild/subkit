# cli-package-transfer-and-reconcile-local-changes

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Workspace-Paket übertragen und lokale Änderung bewahren  
**Who:** Workspace-Betreiber  
**Given:** Zwei isolierte Workspaces, synthetischer Connector und unveröffentlichter Workflow. Export, Abbruch, Installation und Wiederabgleich gehören zu einem Ziel.  
**When:** Selektives ZIP exportieren, Vorschau abbrechen, anschließend installieren und nach lokalem Edit wieder importieren.  
**Read back through:** CLI und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nur gewählte Artefakte und erforderliche Abhängigkeit werden importiert. Abbruch installiert nichts; Wiederholung und Konflikt überschreiben keine lokalen Änderungen.

Harness: [`qa/packages/journey.py`](../../../qa/packages/journey.py)
