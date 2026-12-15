# cli-abort-running-workflow-retains-completed-checkpoint

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Stop a running workflow at an in-flight connector checkpoint  
**Who:** Workflow operator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Start a saved workflow with the signed CLI, wait for its held request, abort the execution and release the receiver.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** automated · suite `cli-workflow-abort`

**Then (acceptance criteria):**

1. Abort during an in-flight connector call preserves a completed step and prevents the next receiver checkpoint.

Harness: [`qa/cli/workflow-operations/abort.mjs`](../../../qa/cli/workflow-operations/abort.mjs)
