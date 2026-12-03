# cli-support-repair-setup-and-confirm-new-diagnosis

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Setup-Blocker beheben und Diagnose neu verifizieren  
**Who:** Support-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Benignen Summarizer-Konfigurationsfehler diagnostizieren, Ursprungswert wiederherstellen und neue Diagnose abrufen.  
**Read back through:** Release-CLI und HTTP  
**Status:** automated · suite `cli-support`

**Then (acceptance criteria):**

1. Direkte Setup-Diagnose und neuer Doctor-Prozess zeigen denselben wiederhergestellten Zustand.

Harness: [`qa/exploratory/cli-support/journey.py`](../../../qa/exploratory/cli-support/journey.py)
