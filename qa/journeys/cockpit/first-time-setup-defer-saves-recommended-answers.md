# first-time-setup-defer-saves-recommended-answers

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ersteinrichtung zurückstellen und nach Neuanmeldung direkt einsteigen  
**Who:** Workspace-Administrator und Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Empfohlene Einstellungen über Not now übernehmen und sich in einem frischen Browserkontext anmelden.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `first-time-settings`

**Then (acceptance criteria):**

1. Vorgaben sind gespeichert und die Ersteinrichtung erscheint beim nächsten Login nicht erneut.

Harness: [`qa/exploratory/first-time-settings/journey.mjs`](../../../qa/exploratory/first-time-settings/journey.mjs)
