# api-caller-and-operator-agree-on-fractional-timezone-budget-reset

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use local midnight for the caller budget calendar  
**Who:** Public API caller and product operator  
**Given:** Managed Cloud, signed Linux Engine, synthetic OIDC caller, operator view, independent provider and host IANA calendar calculation. No system clock changes.  
**When:** Set Pacific/Marquesas, start a synthetic billable call while its calendar date differs from UTC, and reopen both budget views against independently calculated local midnight.  
**Read back through:** Public caller budget and operator app HTTP, independent provider and host IANA time zone calculation  
**Status:** automated · suite `http-budget-local-midnight`

**Then (acceptance criteria):**

1. Caller budget and operator app view use the configured IANA date and matching fractional-offset midnight rather than the Engine UTC date. A real billed call updates the expected local day.

Harness: [`qa/exploratory/operator-caller-budget-local-midnight/journey.mjs`](../../../qa/exploratory/operator-caller-budget-local-midnight/journey.mjs)
