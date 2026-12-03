# http-notifications-immediate-removes-digest-time

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Changing daily digest to immediate replaces the schedule, removes the digest time and preserves the personal timezone.  
**Who:** Workflow operator  
**Given:** Synthetic workflows with separate writer and reader identities.  
**When:** Update workflow metadata and verify the resulting detail and filtered catalog through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Changing daily digest to immediate replaces the schedule, removes the digest time and preserves the personal timezone.

Harness: [`qa/exploratory/http-slug-and-notification-mode/journey.mjs`](../../../qa/exploratory/http-slug-and-notification-mode/journey.mjs)
