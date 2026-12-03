# intake-curator-confirms-combined-source-with-all-originals

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Publish one synthesized source and retain both capture origins  
**Who:** Knowledge curator  
**Given:** Managed Cloud Linux; signed Engine and CLI, synthetic isolated workspace, Cockpit when applicable, built-in mock, and independent readback.  
**When:** Collect two captures, prepare a combined proposal, confirm it in Cockpit, reopen the review from the second item, and read the published source under another identity.  
**Read back through:** Intake HTTP API and Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Confirm one reviewed synthesis from multiple captured items and verify the published source and original links independently.

Harness: [`qa/knowledge-intake/journey.mjs`](../../../qa/knowledge-intake/journey.mjs)
