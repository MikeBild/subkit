# installed-cockpit-share-preview-confirms-bytes-and-cancel-keeps-inbox

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Geteilte Inhalte vor dem Sammeln bestätigen oder verwerfen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Je eine Multipart-Navigation bestätigen und abbrechen. Inbox und heruntergeladene Bytes unabhängig prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `installed-cockpit-positive`

**Then (acceptance criteria):**

1. Bestätigen sammelt Text und Datei ohne Workflow-Start. Abbrechen erzeugt keine Inbox-Einträge.

Harness: [`qa/exploratory/installed-cockpit-positive/journey.mjs`](../../../qa/exploratory/installed-cockpit-positive/journey.mjs)
