# member-new-task-result-follows-workspace-language-at-save

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read a new task result in the workspace language in effect when it was saved  
**Who:** Workspace member and separate task reviewer  
**Given:** Managed Linux with the signed Engine, real Chromium, disposable accounts and a loopback model that derives output from the received prompt language.  
**When:** Create distinct tasks without an Accept-Language header under the German and English workspace settings, run them in Cockpit, and reopen both results as a separate reviewer.  
**Read back through:** Public HTTP and Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Each new task uses the workspace language at save time in its real task prompt and resulting review text. Restore and read back the prior workspace language.

Harness: [`qa/task-personas/journeys.mjs`](../../../qa/task-personas/journeys.mjs)
