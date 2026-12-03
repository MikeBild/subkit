# operator-caller-budget-replay-preserves-billing-ledger

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Bereits abgerechneten Caller-Vorgang sicher wieder lesen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Denselben Vorgangsschlüssel erneut senden und Abrechnung unabhängig vergleichen.  
**Read back through:** HTTP und Cockpit  
**Status:** automated · suite `caller-budget`

**Then (acceptance criteria):**

1. Wiederholung verweist auf die ursprüngliche Ausführung, ohne erneut abzurechnen.

Harness: [`qa/exploratory/caller-budget/journey.mjs`](../../../qa/exploratory/caller-budget/journey.mjs)
