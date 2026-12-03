# people-inviter-keeps-last-link-after-recipient-send-limit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After two sends to one invitee, a third send is rate limited with retry advice and the preceding invitation remains current while another invitee can still receive an invitation.  
**Who:** Workspace administrator  
**Given:** Managed Cloud Linux, signed v12.1.6 Engine, synthetic identities and isolated Compose resources.  
**When:** After two sends to one invitee, a third send is rate limited with retry advice and the preceding invitation remains current while another invitee can still receive an invitation.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Two sends succeed. A third returns 429 rate_limit_exceeded with positive retry advice, preserves the second link, and leaves another recipient eligible for a send.

Harness: [`qa/exploratory/people-delivery-and-history/journey.mjs`](../../../qa/exploratory/people-delivery-and-history/journey.mjs)
