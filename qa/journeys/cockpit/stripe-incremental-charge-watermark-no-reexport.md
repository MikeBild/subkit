# stripe-incremental-charge-watermark-no-reexport

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Export new Stripe charges once, incrementally  
**Who:** Billing operator  
**Read back through:** Cockpit  
**Status:** automated · suite `stripe-recipes` · [#541](https://github.com/MikeBild/subkit/issues/541)

**Then (acceptance criteria):**

1. The released incremental charges recipe, installed against the Stripe connector, exports the initial charges, nothing on a retry, and then only the newly added charge.
