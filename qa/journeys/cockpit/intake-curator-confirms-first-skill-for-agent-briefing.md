# intake-curator-confirms-first-skill-for-agent-briefing

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Publish a first domain skill so another reader can use it in an agent briefing  
**Who:** Intake curator  
**Given:** Managed Cloud Linux; signed Engine and CLI, synthetic isolated workspace, Cockpit when applicable, built-in mock, and independent readback.  
**When:** Collect a practice, prepare a new skill, confirm it in Cockpit, and read fresh domain briefings as a different member on either side of confirmation.  
**Read back through:** Intake HTTP API, Cockpit and signed Linux CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Publish a new reusable instruction from captured intake and verify it appears in a fresh agent briefing only after confirmation.

Harness: [`qa/knowledge-intake/journey.mjs`](../../../qa/knowledge-intake/journey.mjs)
