# cli-support-consume-documented-ndjson-logs

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** CLI-Logs als NDJSON verarbeiten  
**Who:** Support-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** logs --json zweimal mit demselben Filter lesen und nichtleere Zeilen einzeln dekodieren.  
**Read back through:** Release-CLI und HTTP  
**Status:** automated · suite `cli-support`

**Then (acceptance criteria):**

1. Jede nichtleere Zeile enthält ein vollständiges JSON-Objekt.

Harness: [`qa/exploratory/cli-support/journey.py`](../../../qa/exploratory/cli-support/journey.py)
