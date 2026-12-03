# cross-cli-skill-activate-draft-preserves-content-identity

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Activate a draft through the CLI and reopen the same skill and content via HTTP.  
**Who:** Skill curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Activate a draft through the CLI and reopen the same skill and content via HTTP.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-skill-lifecycle-b`

**Then (acceptance criteria):**

1. Activating a draft changes its lifecycle in place without rewriting its saved guidance.

Harness: [`qa/exploratory/cross-cli-skill-lifecycle-b/journey.mjs`](../../../qa/exploratory/cross-cli-skill-lifecycle-b/journey.mjs)
