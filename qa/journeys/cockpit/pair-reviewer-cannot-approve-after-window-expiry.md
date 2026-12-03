# pair-reviewer-cannot-approve-after-window-expiry

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Paar-Freigabe nach Ablauf der geprüften Frist zurückweisen  
**Who:** Workflow-Anfragender und zweiter Reviewer  
**Given:** Disposable workspace and two synthetic people. Three isolated stock-note workflows.  
**When:** Mit einer neuen Sitzung der zweiten Person nach der serverseitig gemeldeten Frist erneut freigeben.  
**Read back through:** Cockpit browser sign-in and authenticated HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The proposed window expires on the real clock. Late approval returns 409 and no authority or result exists.

Harness: [`qa/pair-decisions/journey.mjs`](../../../qa/pair-decisions/journey.mjs)
