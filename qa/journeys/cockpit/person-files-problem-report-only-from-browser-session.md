# person-files-problem-report-only-from-browser-session

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A problem report reaches the workspace inbox only when the person files it signed in in the browser; a script with the person's API key or a system account cannot file one in their name.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** POST /v1/feedback (kind bug, own marker each) with the person's API key, then with a system account's key, then from the person's Cockpit browser session; a separate workspace-admin key lists the feedback inbox; the Engine log is checked independently.  
**Read back through:** Engine HTTP API (person API key, system account key, Cockpit browser session)  
**Status:** automated · suite `launcher-person-files-problem-report-only-from-browser-session`

**Then (acceptance criteria):**

1. POST /v1/feedback | A person in a browser session | Files a report in the workspace inbox." and "Routes that need a browser session answer other callers with 403 human_confirmation_required." (Routes)
