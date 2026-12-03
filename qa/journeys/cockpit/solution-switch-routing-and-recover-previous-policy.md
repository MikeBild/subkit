# solution-switch-routing-and-recover-previous-policy

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Alert-Routing nach Freigabe ändern und frühere Route wiederherstellen  
**Who:** Workflow-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Neue Warnroute vorbereiten, prüfen, freigeben und die vorherige Workflow-Version per CLI wiederherstellen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `solution-lifecycle`

**Then (acceptance criteria):**

1. Während der Prüfung bleibt die alte Version aktiv. Freigegebene Warnung geht an Triage; nach Wiederherstellung geht ein Fehler wieder an Dispatch.

Harness: [`qa/exploratory/solution-lifecycle/journey.mjs`](../../../qa/exploratory/solution-lifecycle/journey.mjs)
