# stripe-retry-customer-creation-once

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Create exactly one Stripe customer when the released recipe is retried  
**Who:** Billing operator  
**Read back through:** Cockpit  
**Status:** automated · suite `stripe-recipes` · [#542](https://github.com/MikeBild/subkit/issues/542)

**Then (acceptance criteria):**

1. The released customer recipe, installed against the Stripe connector, reopens the first result for the same caller idempotency value and reuses one Stripe customer for a separate invocation with the same operation key (idempotency_key).
2. A distinct operation key for the same email creates its own customer, and the recipe with an unbound connector placeholder is refused before any provider call.
