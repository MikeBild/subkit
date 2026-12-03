# persona-observer

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read the outcome of a completed workflow in Cockpit  
**Who:** Workspace viewer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Sign in as a viewer, open completed run detail, and compare the workflow identity/result.  
**Read back through:** Released Cockpit browser UI with public API readback  
**Status:** automated · suite `personas`

**Then (acceptance criteria):**

1. Successful outcome appears in UI and API. The result is not associated with another workflow.

Harness: [`qa/personas/personas.json`](../../../qa/personas/personas.json)
