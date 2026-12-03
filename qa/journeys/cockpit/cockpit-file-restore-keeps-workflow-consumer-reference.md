# cockpit-file-restore-keeps-workflow-consumer-reference

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Frühere Dateiversion wiederherstellen und denselben Workflow ausführen  
**Who:** Datei-Eigentümer und unabhängiges Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Version 1 im Versions-Tab wiederherstellen, Cockpit neu laden und Workflow-Ausgabe sowie bisherige v2 unabhängig lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cockpit-file-history`

**Then (acceptance criteria):**

1. Wiederherstellung fügt eine aktuelle Version an. Derselbe Workflow sendet wieder das Original. Zuvor aktuelle Ersatzfassung bleibt historisch lesbar.

Harness: [`qa/exploratory/cockpit-file-history/journey.mjs`](../../../qa/exploratory/cockpit-file-history/journey.mjs)
