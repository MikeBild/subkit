# approval-delegate-existing-choice-gains-eligibility-after-role-change

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use a saved delegate after an authorized role change  
**Who:** Member and administrator  
**Given:** An isolated workspace and a real approval. Push delivery and delivery time are not verified.  
**When:** Save a delegate who is not eligible, have an administrator make that person a member, and read the same open approval again.  
**Read back through:** Cockpit and an independent HTTP read-back  
**Status:** automated · suite `launcher-qa14484-cockpit`

**Then (acceptance criteria):**

1. The approval first stays with the requester and, after the role change, names the saved delegate without the delegate being saved again.

Harness: [`qa/cockpit/qa14484/journey.mjs`](../../../qa/cockpit/qa14484/journey.mjs)
