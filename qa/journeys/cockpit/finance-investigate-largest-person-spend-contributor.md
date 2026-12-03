# finance-investigate-largest-person-spend-contributor

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Größten Kostentreiber bis zur richtigen Unterhaltung prüfen  
**Who:** Finance-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** View breakdown öffnen und den größten personenbezogenen Beitrag bis zum Chat verfolgen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `usage-investigation`

**Then (acceptance criteria):**

1. Gruppierung und Person stimmen mit der unabhängigen Kostenrechnung überein. Der Drilldown zeigt deren Unterhaltung.

Harness: [`qa/usage-investigation/journey.mjs`](../../../qa/usage-investigation/journey.mjs)
