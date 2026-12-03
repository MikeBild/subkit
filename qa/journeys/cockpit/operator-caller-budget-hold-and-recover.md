# operator-caller-budget-hold-and-recover

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Erschöpften Caller wieder freigeben  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Limit erreichen, weitere Anfrage versuchen, Limit freigeben und erneut anfragen.  
**Read back through:** HTTP und Cockpit  
**Status:** automated · suite `caller-budget`

**Then (acceptance criteria):**

1. Nur der erschöpfte Caller wird gehalten; Anpassung erhält Nutzung und lässt den nächsten zulässigen Vorgang durch.

Harness: [`qa/exploratory/caller-budget/journey.mjs`](../../../qa/exploratory/caller-budget/journey.mjs)
