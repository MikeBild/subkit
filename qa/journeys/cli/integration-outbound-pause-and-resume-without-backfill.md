# integration-outbound-pause-and-resume-without-backfill

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pause and resume established outbound delivery without backfill  
**Who:** Integration maintainer  
**Given:** Managed Cloud, signed Engine and CLI, synthetic loopback receivers and verified Compose teardown.  
**When:** Pause an established subscription, emit a control event, resume and deliver a third event.  
**Read back through:** Signed Linux CLI and HTTP with independent loopback webhook receivers  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. CLI pause suppresses new deliveries for that subscription. Resuming restores future delivery without replaying the paused event.

Harness: [`qa/exploratory/subscription-deliveries/journey.mjs`](../../../qa/exploratory/subscription-deliveries/journey.mjs)
