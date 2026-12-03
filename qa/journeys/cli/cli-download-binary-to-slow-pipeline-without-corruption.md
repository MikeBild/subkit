# cli-download-binary-to-slow-pipeline-without-corruption

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Deliver an intact binary document to a slow consumer through stdout  
**Who:** Warehouse processing operator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Pipe download --output - to a throttled consumer, then compare the complete stream with an independent HTTP download and the original byte hash.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. On stdout, a slower downstream consumer receives the whole binary document without CLI progress text.

Harness: [`qa/cli/workflow-operations/reject-and-recover.mjs`](../../../qa/cli/workflow-operations/reject-and-recover.mjs)
