# integration-outbound-overlap-signing-key-rotation

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Rotate the outbound signing key without breaking receiver verification  
**Who:** Integration maintainer  
**Given:** Managed Cloud, signed Engine and CLI, synthetic loopback receivers and verified Compose teardown.  
**When:** Emit one event before, during and after overlapping signing keys and verify each envelope independently.  
**Read back through:** Signed Linux CLI and HTTP with independent loopback webhook receivers  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The receiver independently verifies just the current signing key, both keys during overlap, and just the promoted key afterward.

Harness: [`qa/exploratory/subscription-deliveries/journey.mjs`](../../../qa/exploratory/subscription-deliveries/journey.mjs)
