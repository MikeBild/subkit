# stripe-reconcile-available-and-pending-balance

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile available and pending Stripe balances completely  
**Who:** Billing operator  
**Read back through:** Cockpit  
**Status:** automated · suite `stripe-recipes` · [#540](https://github.com/MikeBild/subkit/issues/540)

**Then (acceptance criteria):**

1. The released balance transactions recipe, installed against the Stripe connector, returns every transaction across both pages and reconciles net amounts by status without changing provider records.
