# product-caller-reopen-own-execution-without-peer-access

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen a saved app result while keeping the other caller’s run private  
**Who:** Signed-in app user  
**Given:** Managed Cloud Linux, signed Engine and CLI, released Cockpit in Chromium, isolated Compose project and volumes, synthetic app subjects, local issuer and loopback receiver.  
**When:** Run the approved workflow as two separate product users; mint fresh tokens for the same subjects and reopen each own result, then check peer execution visibility.  
**Read back through:** Public HTTP and Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Both fresh caller tokens retrieve their own saved result and are refused the peer execution.

Harness: [`qa/exploratory/recovery-operations/journey.mjs`](../../../qa/exploratory/recovery-operations/journey.mjs)
