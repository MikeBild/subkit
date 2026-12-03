# integration-inbound-expired-event-can-be-resent-fresh

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover a stale webhook event by signing it again  
**Who:** Integration maintainer  
**Given:** Managed Cloud, signed Engine, isolated Compose, trusted loopback and synthetic Standard Webhooks senders.  
**When:** Send a 305-second-old correctly signed event, read the inventory, and resend the same ID with a fresh timestamp.  
**Read back through:** Workflow metadata HTTP, inbound webhook HTTP and authenticated execution readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A correctly signed event older than five minutes returns 401 timestamp_outside_window with no execution. A freshly signed event with the same ID executes once.

Harness: [`qa/exploratory/integration-fixtures-package19/journey.mjs`](../../../qa/exploratory/integration-fixtures-package19/journey.mjs)
