# maintainer-route-future-events-after-active-subscription-retarget

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Route future events of an active subscription to a new target  
**Who:** Integration maintainer  
**Given:** Signed Engine and CLI on Managed Linux with controlled HTTP loopback receivers and the documented permissive setting of the disposable Engine. Real workflow events and no external services.  
**When:** Change the active target in the CLI and independently observe one workflow event before and one after the change.  
**Read back through:** CLI, HTTP and receiver journal  
**Status:** automated · suite `launcher-qa14520-cli`

**Then (acceptance criteria):**

1. The active subscription sends new matching events only to its new target. The independent subscription and the stored targets of earlier deliveries remain unchanged.

Harness: [`qa/cli/qa14520/cases.mjs`](../../../qa/cli/qa14520/cases.mjs)
