# vault-own-crm-renewal-list

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eigene CRM-Verlängerungen mit demselben Workflow abrufen  
**Who:** Account Manager  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Beide Mitglieder legen im signierten CLI gleichnamige persönliche Vault-Einträge an und starten den freigegebenen Workflow.  
**Read back through:** Signiertes CLI, Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `vault-business`

**Then (acceptance criteria):**

1. Jede Person erhält bei eigenem Start ausschließlich die zu ihrem Only-me-Eintrag gehörende Verlängerungsliste.

Harness: [`qa/exploratory/vault-business/journey.mjs`](../../../qa/exploratory/vault-business/journey.mjs)
