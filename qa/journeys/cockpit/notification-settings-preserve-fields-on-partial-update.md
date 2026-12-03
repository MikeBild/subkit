# notification-settings-preserve-fields-on-partial-update

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nur Arbeitszeit per HTTP ändern  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Endzeit allein auf 06:35 setzen und die übrigen gespeicherten Felder vergleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `quiet-hours`

**Then (acceptance criteria):**

1. Die Teilaktualisierung ändert die Endzeit und erhält die übrigen Präferenzen.

Harness: [`qa/quiet-hours/journey.mjs`](../../../qa/quiet-hours/journey.mjs)
