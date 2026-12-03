# half-even-reconcile-mixed-statement

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Abrechnung mit Half-even für Beträge und Gutschriften entscheiden  
**Who:** Finanzprüfer und Terminoperator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Fünf Posten getrennt runden, zwei Abrechnungen vergleichen und die gespeicherte Freigabeentscheidung lesen.  
**Read back through:** Freigegebener Workflow und unabhängige Ergebnis-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Half-even ergibt 24,44. Passender Auszug wird freigegeben; 24,43 bleibt mit einer Differenz von 0,01 zur Prüfung offen.

Harness: [`qa/business-data/journeys.mjs`](../../../qa/business-data/journeys.mjs)
