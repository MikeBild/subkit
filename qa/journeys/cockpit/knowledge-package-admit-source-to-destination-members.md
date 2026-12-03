# knowledge-package-admit-source-to-destination-members

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Handbuch paketieren und im Ziel für Mitglieder freigeben  
**Who:** Wissenskurator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Wissen exportieren, im Ziel importieren, im Cockpit freigeben und als Mitglied lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `knowledge-package`

**Then (acceptance criteria):**

1. Vor Freigabe bleibt das Handbuch für Mitglieder unsichtbar. Nach Freigabe ist der Inhalt unter einer neuen Quell-ID lesbar. Identischer Import legt keine Kopie an.

Harness: [`qa/exploratory/package-credential-handoff/run.sh`](../../../qa/exploratory/package-credential-handoff/run.sh)
