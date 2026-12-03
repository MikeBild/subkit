# vault-workspace-stockroom-dispatch-totals

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Mit demselben Workspace-Handle korrekte Versandmengen je Umgebung lesen  
**Who:** Versandoperator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Workspace-Handle in Test und Produktion hinterlegen, dieselbe Workflow-Version separat freigeben und in jeder Umgebung ausführen.  
**Read back through:** Signiertes CLI, Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `vault-business`

**Then (acceptance criteria):**

1. Test und Produktion verwenden jeweils den Vault-Eintrag der gewählten Umgebung und liefern die zugehörige Lagermenge.

Harness: [`qa/exploratory/vault-business/journey.mjs`](../../../qa/exploratory/vault-business/journey.mjs)
