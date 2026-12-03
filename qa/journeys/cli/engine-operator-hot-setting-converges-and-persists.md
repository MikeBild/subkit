# engine-operator-hot-setting-converges-and-persists

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Wirksame Engine-Einstellung ohne Neustart ändern  
**Who:** Engine-Betreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Log-Level per CLI setzen und effektiven Wert über CLI und HTTP lesen.  
**Read back through:** CLI und HTTP  
**Status:** automated · suite `engine-settings-persistence`

**Then (acceptance criteria):**

1. Änderung wird ohne Neustart wirksam und bleibt nach einem späteren Neustart gespeichert.

Harness: [`qa/settings/log-level-persistence.mjs`](../../../qa/settings/log-level-persistence.mjs)
