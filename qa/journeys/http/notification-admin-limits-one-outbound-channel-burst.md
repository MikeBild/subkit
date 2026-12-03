# notification-admin-limits-one-outbound-channel-burst

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ratenlimit hält nur den gewählten Zustellkanal zurück  
**Who:** Workspace administrator  
**Given:** Managed Cloud, signed Engine, isolated Slack-compatible receiver, independently correlated delivery receipts.  
**When:** Configure one channel at one event per minute, then trigger two matching failures within the interval and one after refill.  
**Read back through:** Signed Engine HTTP and independent Slack-compatible receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The limited destination receives the first notification, skips a second before refill and receives the next after refill. The control receives all three.
