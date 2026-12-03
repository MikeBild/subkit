# persona-draft-author

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Create, edit and reload a workflow draft  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Save a synthetic draft, edit its transform, then read it back.  
**Read back through:** Released public workflow API  
**Status:** automated · suite `personas`

**Then (acceptance criteria):**

1. The updated definition and version survive reload. The draft remains inactive.

Harness: [`qa/personas/personas.json`](../../../qa/personas/personas.json)
