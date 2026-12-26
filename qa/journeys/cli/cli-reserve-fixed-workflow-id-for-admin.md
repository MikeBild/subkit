# cli-reserve-fixed-workflow-id-for-admin

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reserve operator-chosen workflow UUIDs for administrators  
**Who:** Application onboarding administrator  
**Given:** Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.  
**When:** Try to create a fixed workflow UUID as a member. Read the UUID and slug independently, create a normal workflow as the member, then reserve the exact UUID as an administrator.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** automated · suite `launcher-qa14497-cli`

**Then (acceptance criteria):**

1. A member can create an ordinary workflow but receives 403 forbidden for a chosen ID. The rejected ID and slug remain unused. An administrator can then create exactly that ID.

Harness: [`qa/cli/qa14497/cases.mjs`](../../../qa/cli/qa14497/cases.mjs)
