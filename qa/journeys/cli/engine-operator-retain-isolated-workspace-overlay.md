# engine-operator-retain-isolated-workspace-overlay

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Workspace-Einstellung getrennt von Engine-Vorgabe speichern  
**Who:** Engine-Betreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** ui.theme für den Workspace setzen, beide Ebenen lesen und nach Neustart erneut prüfen.  
**Read back through:** CLI und HTTP  
**Status:** automated · suite `engine-settings-persistence`

**Then (acceptance criteria):**

1. Workspace hat eigenen Wert, Engine-Standard bleibt unverändert.

Harness: [`qa/settings/log-level-persistence.mjs`](../../../qa/settings/log-level-persistence.mjs)
