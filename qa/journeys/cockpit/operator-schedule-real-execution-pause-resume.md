# operator-schedule-real-execution-pause-resume

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Control actual scheduled executions across a pause and resume and verify missed times produce one catch-up execution  
**Who:** Workflow operator  
**Given:** Disposable release stack, one synthetic transform, dev authority, no connectors or external writes; subsequent routine firings were outside the observation window.  
**When:** Wait for a real due run, pause through two UTC due times, resume the same schedule, and read resulting executions and occurrences independently  
**Read back through:** Released public workflow, schedule, execution and history HTTP APIs with a scoped grant from the released Cockpit browser session  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Während der zwei pausierten Fälligkeiten bleibt die Menge der Ausführungen gleich. Nach dem Fortsetzen entsteht genau ein Nachhollauf für denselben Zeitplan und Workflow.

Harness: [`qa/exploratory/scheduled-occurrences.py`](../../../qa/exploratory/scheduled-occurrences.py)
