# integration-google-chat-strict-reply-fails-without-new-thread

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refuse a strict Google Chat reply to a missing thread without opening another thread  
**Who:** Integration maintainer  
**Given:** Managed Cloud, signed Engine and CLI, isolated Compose, synthetic webhook receiver and contract-faithful Google Chat REST fixture.  
**When:** Run the strict reply against a missing thread, reopen the failed step, then send the same operation to an existing thread.  
**Read back through:** Signed CLI, HTTP execution and delivery readback, and local provider receivers  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A strict reply to a missing thread returns provider 404 NOT_FOUND, produces a failed Engine execution, and creates no message. A reply to a known thread succeeds.

Harness: [`qa/exploratory/subscription-deliveries/journey.mjs`](../../../qa/exploratory/subscription-deliveries/journey.mjs)
