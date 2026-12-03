# integration-outbound-page-newest-deliveries-without-gaps

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Page subscription deliveries newest first without gaps  
**Who:** Integration maintainer  
**Given:** Managed Cloud, signed Engine and CLI, isolated Compose, synthetic webhook receiver and contract-faithful Google Chat REST fixture.  
**When:** Produce three confirmed deliveries and read the signed CLI at offsets zero, two and three against independent HTTP history.  
**Read back through:** Signed CLI, HTTP execution and delivery readback, and local provider receivers  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The signed CLI lists delivery history newest first. Pages of size two cover three deliveries exactly once, and the page after the end is empty.

Harness: [`qa/exploratory/subscription-deliveries/journey.mjs`](../../../qa/exploratory/subscription-deliveries/journey.mjs)
