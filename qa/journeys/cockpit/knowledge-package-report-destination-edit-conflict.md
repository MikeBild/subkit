# knowledge-package-report-destination-edit-conflict

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Lokale Änderung beim erneuten Wissensimport als Konflikt erkennen  
**Who:** Wissenskurator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Freigegebenes Handbuch im Ziel ändern und dieselbe ZIP erneut prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `knowledge-package`

**Then (acceptance criteria):**

1. Der Importplan meldet den Zielkonflikt und bewahrt die bearbeitete Zielversion.

Harness: [`qa/exploratory/package-credential-handoff/run.sh`](../../../qa/exploratory/package-credential-handoff/run.sh)
