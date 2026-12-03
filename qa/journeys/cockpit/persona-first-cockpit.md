# persona-first-cockpit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Orient in Cockpit in English on desktop and German on mobile  
**Who:** First-time workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Sign in, choose locale, skip optional setup, and open Overview in fresh desktop and mobile browser contexts.  
**Read back through:** Released Cockpit browser UI  
**Status:** automated · suite `personas`

**Then (acceptance criteria):**

1. Overview has the expected translated navigation and heading. Overview has no horizontal document overflow.

Harness: [`qa/personas/personas.json`](../../../qa/personas/personas.json)
