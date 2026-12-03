# engine-agent-skill-installer-writes-verbatim-skill-in-selected-directory

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Install the documented skill into an isolated override directory and compare its Markdown with the read-only route.  
**Who:** Release operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Run the skill installer in a scratch override directory and read the public Markdown.  
**Read back through:** HTTP + shell installer  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The isolated installer creates the skill in its override directory, with the same bytes as the read-only Markdown route.

Harness: [`qa/exploratory/release-distribution-contract/journey.mjs`](../../../qa/exploratory/release-distribution-contract/journey.mjs)
