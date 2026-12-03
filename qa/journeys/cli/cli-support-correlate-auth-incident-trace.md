# cli-support-correlate-auth-incident-trace

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Abgewiesenen Authentifizierungsversuch im Log korrelieren  
**Who:** Support-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Kontrollierten HTTP-401-Versuch mit gefilterten CLI-Logs und direktem Log-Ring abgleichen.  
**Read back through:** Release-CLI und HTTP  
**Status:** automated · suite `cli-support`

**Then (acceptance criteria):**

1. Beide Log-Quellen enthalten dieselbe Trace-ID des synthetischen Vorfalls.

Harness: [`qa/exploratory/cli-support/journey.py`](../../../qa/exploratory/cli-support/journey.py)
