# usage-refresh-open-history-after-rate-save

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Offene Kostenhistorie nach Tarifkorrektur abgleichen  
**Who:** Nutzungsprüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Tarif speichern und dieselbe offene Modellhistorie gegen API und Neuladen prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `finance-operating`

**Then (acceptance criteria):**

1. Die offene Historie zeigt nach Tarifänderung die neu berechneten Kosten bei gleichen Aufrufen.

Harness: [`qa/finance/operating/journey.mjs`](../../../qa/finance/operating/journey.mjs)
