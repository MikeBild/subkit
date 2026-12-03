# chat-composer-reject-stale-selection-atomically

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Veraltete Auswahl vollständig ablehnen und korrigieren  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Gültige und entfernte ID zusammen übernehmen, anschließend nur gültige wiederholen.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Erste Übernahme bleibt ohne Teilwirkung; korrigierte Auswahl verknüpft genau eine Datei.

Harness: [`qa/exploratory/chat-composer-handoff/cases.mjs`](../../../qa/exploratory/chat-composer-handoff/cases.mjs)
