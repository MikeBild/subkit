# intake-curator-distinguishes-same-title-captures-by-group

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open the intended original among same-title captures grouped by category  
**Who:** Intake curator  
**Given:** Managed Cloud Linux; signed Engine and CLI, synthetic isolated workspace, Cockpit when applicable, built-in mock, and independent readback.  
**When:** Open Intake grouped by category, select the matching row under each group, then read the item through another member.  
**Read back through:** Cockpit and Intake HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Use the Cockpit category groups to open the desired original among two same-title captures and verify each item retains its own source URL and exact current category.

Harness: [`qa/knowledge-intake/journey.mjs`](../../../qa/knowledge-intake/journey.mjs)
