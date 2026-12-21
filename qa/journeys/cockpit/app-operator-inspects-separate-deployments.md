# app-operator-inspects-separate-deployments

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Attribute two app deployments unambiguously before a change  
**Who:** Workspace administrator  
**Given:** A signed Linux release, synthetic app callers, two parallel deployments and a dedicated receiver. Independent HTTP, ledger and receiver evidence.  
**When:** Open the production app and the preview app separately with the signed CLI and read identities, workflow, readiness and usage against HTTP and the ledger.  
**Read back through:** Cockpit and an independent HTTP read-back  
**Status:** automated · suite `launcher-qa14484-cockpit`

**Then (acceptance criteria):**

1. For each app, the caller and the workflow match the HTTP data. Readiness and usage are attributed to the correct deployment.

Harness: [`qa/cockpit/qa14484/journey.mjs`](../../../qa/cockpit/qa14484/journey.mjs)
