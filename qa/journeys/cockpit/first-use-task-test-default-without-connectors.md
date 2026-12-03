# first-use-task-test-default-without-connectors

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aufgabe im neuen Workspace ohne Konnektoren in Test anlegen  
**Who:** Neues Workspace-Mitglied und Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Als neues Mitglied Not now wählen, frisch anmelden und eine Aufgabe ohne Konnektoren anlegen.  
**Read back through:** Cockpit und HTTP  
**Status:** automated · suite `first-use-approver`

**Then (acceptance criteria):**

1. Das gespeicherte Test first gilt auch ohne Konnektoren für die neue Aufgabe.

Harness: [`qa/exploratory/first-use-approver-binding/journey.mjs`](../../../qa/exploratory/first-use-approver-binding/journey.mjs)
