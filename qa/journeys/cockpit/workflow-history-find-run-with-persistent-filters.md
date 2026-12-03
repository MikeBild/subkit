# workflow-history-find-run-with-persistent-filters

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gesuchten Lauf in gefilterter Historie wiederfinden  
**Who:** Workflow-Betreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Filter und Suche setzen, zu einer Ausführung navigieren, zurückkehren und gespeicherten älteren Link öffnen.  
**Read back through:** Cockpit, HTTP und Release-CLI  
**Status:** automated · suite `workflow-history`

**Then (acceptance criteria):**

1. Filter zeigen genau passende Ausführungen und bleiben beim Zurückkehren erhalten. Alter Link lädt weiterhin dasselbe Ergebnis.

Harness: [`qa/exploratory/workflow-history/cases.mjs`](../../../qa/exploratory/workflow-history/cases.mjs)
