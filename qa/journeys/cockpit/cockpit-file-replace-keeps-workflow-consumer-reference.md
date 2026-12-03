# cockpit-file-replace-keeps-workflow-consumer-reference

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Datei in Cockpit ersetzen und bestehenden Workflow weiterverwenden  
**Who:** Datei-Eigentümer und unabhängiges Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Datei im nativen Cockpit-Dateidialog ersetzen, gespeicherten Workflow erneut ausführen und aktuelle sowie frühere Bytes als Mitglied lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cockpit-file-history`

**Then (acceptance criteria):**

1. Derselbe Workflow verweist auf dieselbe Datei und sendet die neue Fassung. Ursprüngliche v1 bleibt abrufbar.

Harness: [`qa/exploratory/cockpit-file-history/journey.mjs`](../../../qa/exploratory/cockpit-file-history/journey.mjs)
