# keyboard-close-side-panel-restores-trigger

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Details-Seitenleiste mit Tastatur schließen  
**Who:** Tastatur-Nutzer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Seitenleiste per Ctrl+J öffnen und mit Escape schließen.  
**Read back through:** Cockpit und HTTP  
**Status:** automated · suite `keyboard-cockpit`

**Then (acceptance criteria):**

1. Fokus kehrt zum benannten Auslöser zurück, der nächste Tab erreicht ein benanntes Feld.

Harness: [`qa/exploratory/keyboard-cockpit/cases.mjs`](../../../qa/exploratory/keyboard-cockpit/cases.mjs)
