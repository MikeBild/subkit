# cli-run-saved-workflow-with-local-document-input

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Deliver a local document as a named saved-workflow input  
**Who:** Dispatch operator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Run a saved workflow with a named local document input and a separate dispatch marker. Read the execution independently and parse the receiver's multipart body.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A CLI local document becomes the workflow multipart part while the separately supplied marker survives.

Harness: [`qa/cli/workflow-operations/journey.mjs`](../../../qa/cli/workflow-operations/journey.mjs)
