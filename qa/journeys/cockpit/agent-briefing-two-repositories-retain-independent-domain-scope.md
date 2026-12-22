# agent-briefing-two-repositories-retain-independent-domain-scope

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read confirmed knowledge in the matching repository briefing and extend its domains  
**Who:** Developer with two repositories  
**Given:** Signed CLI, HTTP MCP and a human confirmation in the cockpit. The proposal is prepared through the Intake API; the native agent surface and model generation are outside the experiment.  
**When:** Use the configured profile in two repositories, confirm the intake handover in the cockpit and extend inventory with supply.  
**Read back through:** Cockpit and an independent HTTP read-back  
**Status:** automated · suite `launcher-qa14475-cockpit`

**Then (acceptance criteria):**

1. Before confirmation the draft stays invisible. After confirmation inventory finds the confirmed source and keeps it after the extension. Research stays separate.

Harness: [`qa/cockpit/qa14475/cases.mjs`](../../../qa/cockpit/qa14475/cases.mjs)
