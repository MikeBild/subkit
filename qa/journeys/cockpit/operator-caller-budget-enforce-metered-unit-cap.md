# operator-caller-budget-enforce-metered-unit-cap

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Weitere bezahlte Runde derselben Einheit blockieren  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Für eine ausgeschöpfte Einheit einen neuen Vorgangsschlüssel senden.  
**Read back through:** HTTP und Cockpit  
**Status:** automated · suite `caller-budget`

**Then (acceptance criteria):**

1. Keine neue Ausführung oder Anbieterabrechnung nach dem Rundenlimit.

Harness: [`qa/exploratory/caller-budget/journey.mjs`](../../../qa/exploratory/caller-budget/journey.mjs)
