# cli-recover-from-wrong-workflow-input-type

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Correct a wrong workflow input type after a refusal  
**Who:** Workflow operator  
**Given:** Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.  
**When:** Start a saved workflow by CLI with a number where its schema requires text. Retry with the correct Unicode string and read both execution histories separately.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An invalid input type returns HTTP 400 input_schema_violation and leaves no new execution. The corrected input succeeds and leaves exactly one execution.

Harness: [`qa/cli/package27/round4.mjs`](../../../qa/cli/package27/round4.mjs)
