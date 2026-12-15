# finance-operator-reopen-exact-stripe-charge-reconciliation

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen a single selected Stripe charge with amount, refund and the correct booking instant for reconciliation.  
**Who:** Finance operator  
**Given:** Signed standalone Linux Engine in local workspace mode on Managed Cloud, isolated release Compose PostgreSQL, filesystem object storage and loopback synthetic receiver.  
**When:** Run the published Stripe Get a charge workflow with its saved connector ID and the selected synthetic charge ID.  
**Read back through:** HTTP with a signed local workspace session for activation  
**Status:** automated · suite `launcher-recipe-stripe-charge`

**Then (acceptance criteria):**

1. One selected-charge read returns the exact amount, refund, currency, booking time and description.

Harness: [`qa/exploratory/package18-recipes/journey.mjs`](../../../qa/exploratory/package18-recipes/journey.mjs)
