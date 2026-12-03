# usage-reconcile-model-groups-and-run-detail

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Modellgruppen gegen einzelne Laufdetails prüfen  
**Who:** Nutzungsprüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Modelle gruppieren und einzelne Laufdetails gegen Provider prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `finance-operating`

**Then (acceptance criteria):**

1. Gruppierte und einzelne Token- und Kostensummen stimmen mit den unabhängigen Aufrufen überein.

Harness: [`qa/finance/operating/journey.mjs`](../../../qa/finance/operating/journey.mjs)
