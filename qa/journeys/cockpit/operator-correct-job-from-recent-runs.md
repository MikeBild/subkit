# operator-correct-job-from-recent-runs

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Fehlgeschlagenen Auftrag mit korrigierter Referenz erneut starten  
**Who:** Workflow-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Fehler über Cockpit öffnen und über CLI dieselbe Workflow-Version mit korrigierter Eingabe erneut starten.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `operator-remediation`

**Then (acceptance criteria):**

1. Korrigierter Auftrag liefert seinen Bericht. Kind verweist auf das Original; Status, ursprünglicher Input und fehlender Bericht bleiben unverändert.

Harness: [`qa/exploratory/operator-remediation/journey.mjs`](../../../qa/exploratory/operator-remediation/journey.mjs)
