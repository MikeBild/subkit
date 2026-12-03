# cli-support-distinguish-invalid-key-from-engine-outage

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ungültigen CLI-Schlüssel von Engine-Ausfall unterscheiden  
**Who:** Support-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Doctor mit einem ungültigen Profil-Schlüssel ausführen; Health, Readiness und Identität separat lesen.  
**Read back through:** Release-CLI und HTTP  
**Status:** automated · suite `cli-support`

**Then (acceptance criteria):**

1. Doctor meldet Authentifizierung blockiert und Engine weiterhin erreichbar.

Harness: [`qa/exploratory/cli-support/journey.py`](../../../qa/exploratory/cli-support/journey.py)
