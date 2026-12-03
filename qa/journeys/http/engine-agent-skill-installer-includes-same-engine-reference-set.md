# engine-agent-skill-installer-includes-same-engine-reference-set

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Install the referenced decision and setup pages and compare them with the serving Engine.  
**Who:** Release operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Read each page installed with the skill and compare with direct Engine requests.  
**Read back through:** HTTP + shell installer  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The override directory contains the expected reference pages, each identical to a new direct read from the serving Engine.

Harness: [`qa/exploratory/release-distribution-contract/journey.mjs`](../../../qa/exploratory/release-distribution-contract/journey.mjs)
