# keyboard-dismiss-destructive-dialog-restores-focus

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Löschdialog verlassen und Fokus zurückerhalten  
**Who:** Tastatur-Nutzer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Löschdialog per Tastatur öffnen und mit Escape abbrechen; Fokus und Objekt lesen.  
**Read back through:** Cockpit und HTTP  
**Status:** automated · suite `keyboard-cockpit`

**Then (acceptance criteria):**

1. Connector bleibt bestehen, Fokus kehrt zum auslösenden Menü zurück.

Harness: [`qa/exploratory/keyboard-cockpit/cases.mjs`](../../../qa/exploratory/keyboard-cockpit/cases.mjs)
