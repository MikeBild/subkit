# integration-outbound-delete-ends-delivery-keeps-sibling

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Stop one outbound subscription while keeping its sibling active  
**Who:** Subscription integration maintainer  
**Given:** Managed Cloud, signed Engine and CLI, isolated Compose storage and synthetic local HTTP receivers.  
**When:** Start an event that reaches both receivers, delete one subscription through the signed CLI, then produce two more events.  
**Read back through:** Signed Linux CLI, independent HTTP subscription and delivery readback, and two loopback receivers  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. CLI deletes the selected active subscription. HTTP GET returns 404 not_found. New events reach only the sibling receiver.

Harness: [`qa/exploratory/subscription-deliveries/journey.mjs`](../../../qa/exploratory/subscription-deliveries/journey.mjs)
