# first-time-job-services-personalize-chat-home-and-new-chat

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Prepare the same personal first job from Chat home and a new chat  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Save a custom job and two services, sign in again, and select the starter from the landing page and an explicitly opened new chat.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated · suite `first-time-settings`

**Then (acceptance criteria):**

1. Both composers contain the same saved job and both service names. The workflow and connector inventories stay unchanged.

Harness: [`qa/exploratory/first-time-settings/journey.mjs`](../../../qa/exploratory/first-time-settings/journey.mjs)
