# pair-requester-cannot-approve-in-second-session

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zustimmung derselben Person aus einer zweiten Sitzung abweisen  
**Who:** Workflow-Anfragender und zweiter Reviewer  
**Given:** Disposable workspace and two synthetic people. Three isolated stock-note workflows.  
**When:** Dasselbe Konto erneut anmelden, über die neue Sitzung zustimmen und anschließend mit einer anderen Person freigeben.  
**Read back through:** Cockpit browser sign-in and authenticated HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A fresh session of the requester receives 403. A separate reviewer can then approve and the workflow produces the expected persisted result.

Harness: [`qa/pair-decisions/journey.mjs`](../../../qa/pair-decisions/journey.mjs)
