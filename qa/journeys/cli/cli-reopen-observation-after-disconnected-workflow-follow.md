# cli-reopen-observation-after-disconnected-workflow-follow

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover live workflow observation after a stream interruption  
**Who:** Dispatch operator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Cut only the CLI stream while a saved workflow is still running. Release its receiver and open a fresh tail for the original execution ID.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Losing the original CLI stream cannot cancel the execution. A new tail process can read its terminal event.

Harness: [`qa/cli/workflow-operations/resume-and-names.mjs`](../../../qa/cli/workflow-operations/resume-and-names.mjs)
