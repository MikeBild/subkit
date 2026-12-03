# cli-vault-reveal-requires-confirmation-and-audits

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reveal a Vault value only after confirmation and audit that reveal  
**Who:** Vault administrator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Add a synthetic value via stdin. Attempt reveal without confirmation, then explicitly confirm and read item activity and audit history over HTTP.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A secret is masked in metadata, reveal without confirmation discloses nothing and adds no reveal event, and the confirmed reveal records exactly one correlated event.

Harness: [`qa/cli/lifecycle/journey.mjs`](../../../qa/cli/lifecycle/journey.mjs)
