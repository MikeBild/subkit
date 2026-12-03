# task-conflicting-owner-admin-answers-dispatch-only-one-checkpoint

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zwei konkurrierende Antworten auf eine Aufgabenfrage eindeutig entscheiden  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Zwei unterschiedliche Auswahlen aus getrennten Sitzungen gleichzeitig absenden und den Empfänger separat lesen.  
**Read back through:** Signed Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Owner and administrator submit different choices on the same single-choice question. One answer is accepted and reaches the receiver once.

Harness: [`qa/exploratory/task-pending-decision/journey.mjs`](../../../qa/exploratory/task-pending-decision/journey.mjs)
