# finance-retains-decimal-cent-above-javascript-integer-range

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Add a one-cent bookkeeping adjustment to a decimal-string balance beyond the safe integer range and reopen the exact amount.  
**Who:** Finance workflow author  
**Given:** Managed Cloud Linux, signed v12.1.6 Engine, synthetic identities and isolated Compose resources.  
**When:** Add a one-cent bookkeeping adjustment to a decimal-string balance beyond the safe integer range and reopen the exact amount.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The adjustment adds exactly one cent to an integer-range decimal balance and keeps an ordinary cent adjustment exact.

Harness: [`qa/exploratory/people-delivery-and-history/journey.mjs`](../../../qa/exploratory/people-delivery-and-history/journey.mjs)
