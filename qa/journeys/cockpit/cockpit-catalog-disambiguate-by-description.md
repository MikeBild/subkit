# cockpit-catalog-disambiguate-by-description

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ähnliche Katalogtreffer über die Beschreibung unterscheiden  
**Who:** Katalog-Mitglied und Kurator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Nach gemeinsamen Titeln und danach nach CobaltLedger suchen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `catalog-discovery`

**Then (acceptance criteria):**

1. Die Beschreibungssuche findet nur den passenden ursprünglichen Workflow.

Harness: [`qa/catalog-discovery/journey.mjs`](../../../qa/catalog-discovery/journey.mjs)
