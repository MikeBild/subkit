# runbook-contents-target-and-order

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Im Inhaltsverzeichnis des Wissens-Runbooks zur richtigen Überschrift springen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Langes Runbook öffnen, echte Einträge per Klick und Enter verwenden, Codeblöcke und Anzeige nach Reload prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `runbook-reading`

**Then (acceptance criteria):**

1. Contents zeigt alle fünf echten Überschriften in Reihenfolge und keine aus Codeblöcken. Doppelte und Unicode-Überschriften führen zum richtigen Anker.

Harness: [`qa/runbook-reading/journey.mjs`](../../../qa/runbook-reading/journey.mjs)
