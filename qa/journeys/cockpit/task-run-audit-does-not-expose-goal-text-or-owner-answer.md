# task-run-audit-does-not-expose-goal-text-or-owner-answer

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zieltext und echte Antwort aus dem Audit eines Aufgabenlaufs heraushalten  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Eine wartende Aufgabe im Cockpit beantworten, tatsächliche Fortsetzung abwarten und stoppen. Ziel, Antwort und Audit als separater Admin zurücklesen.  
**Read back through:** Cockpit chat and audit timeline, separate administrator HTTP audit, task and conversation readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The audit has task-run start, wait and stop records identifying the task and run, with neither the original goal marker nor the actual owner answer in any run audit field. Those strings remain present in the scoped task and conversation.

Harness: [`qa/task-criterion/journey.mjs`](../../../qa/task-criterion/journey.mjs)
