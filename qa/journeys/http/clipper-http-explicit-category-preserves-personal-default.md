# clipper-http-explicit-category-preserves-personal-default

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Choose a one-off category without changing personal defaults  
**Who:** Clip collector  
**Given:** Synthetic clips and notes, two independent identities and isolated signed Engine.  
**When:** Set distinct per-user defaults, collect with and without an explicit category, and reopen the clips through the other identity.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-clipper-desktop-capture-consistency`

**Then (acceptance criteria):**

1. A clip without a category uses the caller default. An explicit choice applies only to that clip, and the other user keeps a different default.

Harness: [`qa/exploratory/clipper-desktop-capture-consistency/journey.mjs`](../../../qa/exploratory/clipper-desktop-capture-consistency/journey.mjs)
