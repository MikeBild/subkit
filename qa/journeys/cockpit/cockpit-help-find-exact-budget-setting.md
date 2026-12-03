# cockpit-help-find-exact-budget-setting

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Budgetsteuerung über die Hilfe finden  
**Who:** Cockpit-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Hilfe nach AI budget durchsuchen und den empfohlenen Settings-Pfad öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cockpit-help`

**Then (acceptance criteria):**

1. Die Anleitung führt zur tatsächlichen Budgetsteuerung und die Optionen entsprechen der öffentlichen Rücklesung.

Harness: [`qa/exploratory/cockpit-help/cases.mjs`](../../../qa/exploratory/cockpit-help/cases.mjs)
