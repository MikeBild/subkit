# cli-revoke-one-key-during-continuous-calls

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Revoke one credential used by a connected polling caller  
**Who:** Workspace administrator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Poll with a persistent HTTP client, revoke one of two keys via CLI, and repeat reads on the retained socket.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Revocation stops the next requests from an already connected polling client while a sibling credential retains access.

Harness: [`qa/cli/lifecycle/journey.mjs`](../../../qa/cli/lifecycle/journey.mjs)
