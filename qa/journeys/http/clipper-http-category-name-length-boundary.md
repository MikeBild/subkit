# clipper-http-category-name-length-boundary

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collect into a category at the documented length limit  
**Who:** Intake user  
**Given:** Two independent identities in one isolated local workspace.  
**When:** Submit otherwise valid synthetic clips with 40 and 41 character category names.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-clipper-http-edit-boundaries`

**Then (acceptance criteria):**

1. A 40-character category is accepted and independently readable. A 41-character category is rejected and creates no clip.

Harness: [`qa/exploratory/clipper-http-edit-boundaries/journey.mjs`](../../../qa/exploratory/clipper-http-edit-boundaries/journey.mjs)
