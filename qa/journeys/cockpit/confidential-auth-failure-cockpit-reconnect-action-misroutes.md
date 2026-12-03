# confidential-auth-failure-cockpit-reconnect-action-misroutes

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aus vertraulichem Anmeldefehler zur betroffenen Verbindung wechseln  
**Who:** Workflow-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Im Cockpit die angebotene Abhilfe für einen vertraulichen Sign-in-rejected-Fehler öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cockpit-reconnect`

**Then (acceptance criteria):**

1. Die Abhilfe führt zur betroffenen Verbindung, damit der Operator sie erneut verbinden kann.

Harness: [`qa/exploratory/confidential-failure-recovery/journey.mjs`](../../../qa/exploratory/confidential-failure-recovery/journey.mjs)
