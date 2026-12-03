# finance-reconcile-usage-csv-utc

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nutzungsdaten nach UTC-Zeitintervall abgleichen  
**Who:** Finanzprüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Cockpit-Bericht für zwei Zeitfenster exportieren und gegen Ledger und API prüfen.  
**Read back through:** Cockpit und CSV  
**Status:** automated · suite `finance-usage-utc`

**Then (acceptance criteria):**

1. CSV und Ledger ordnen dieselben Aufrufe den angefragten UTC-Stunden und -Tagen zu.

Harness: [`qa/finance/usage.mjs`](../../../qa/finance/usage.mjs)
