# app-operator-restores-target-deployment-with-preview-continuity

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Roll back one target deployment and keep the parallel preview available  
**Who:** Workspace administrator  
**Given:** A signed Linux release, synthetic app callers, two parallel deployments and a dedicated receiver. Independent HTTP, ledger and receiver evidence.  
**When:** Revoke the current production approval, remove the production configuration specifically, restore the original definition from the CLI history and approve it again. Check the preview separately.  
**Read back through:** Cockpit and an independent HTTP read-back  
**Status:** automated · suite `launcher-qa14484-cockpit`

**Then (acceptance criteria):**

1. Only the target caller temporarily loses access. After the renewed approval the same caller returns the baseline result. The preview keeps working on its previous version.

Harness: [`qa/cockpit/qa14484/journey.mjs`](../../../qa/cockpit/qa14484/journey.mjs)
