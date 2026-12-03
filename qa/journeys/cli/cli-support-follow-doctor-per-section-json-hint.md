# cli-support-follow-doctor-per-section-json-hint

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Empfohlenen Doctor-Befehl für Abschnittsdetails nutzen  
**Who:** Support-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Bei Setup-Blockade den empfohlenen doctor --json Befehl ausführen und getrennte Setup-Diagnose vergleichen.  
**Read back through:** Release-CLI und HTTP  
**Status:** automated · suite `cli-support`

**Then (acceptance criteria):**

1. Der empfohlene JSON-Befehl zeigt die angekündigten Abschnittsdetails.

Harness: [`qa/exploratory/cli-support/journey.py`](../../../qa/exploratory/cli-support/journey.py)
