# integration-google-chat-retry-request-id-keeps-one-message

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retry a Google Chat send using the same provider request ID  
**Who:** Integration maintainer  
**Given:** Managed Cloud, signed Engine and CLI, isolated Compose, synthetic webhook receiver and contract-faithful Google Chat REST fixture.  
**When:** Run the same Chat workflow twice with one request ID, then reopen both step results and inspect the provider journal.  
**Read back through:** Signed CLI, HTTP execution and delivery readback, and local provider receivers  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Two product executions send the same Google Chat requestId and receive the original message resource, with exactly one message persisted.

Harness: [`qa/exploratory/subscription-deliveries/journey.mjs`](../../../qa/exploratory/subscription-deliveries/journey.mjs)
