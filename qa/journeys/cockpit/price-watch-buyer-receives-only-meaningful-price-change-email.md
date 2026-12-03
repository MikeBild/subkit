# price-watch-buyer-receives-only-meaningful-price-change-email

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Receive a meaningful email for each observed change on a monitored price page without duplicate alerts for unchanged prices.  
**Who:** Purchasing operator  
**Given:** Signed v12.1.6 Engine, synthetic reviewer and member, manual checks of one approved version, owned loopback HTML and independent mailbox/checkpoint readback. No external email.  
**When:** Review the bounded price-watch workflow, run successive checks as a member, and read the receiver ledger independently.  
**Read back through:** Cockpit History and authenticated workflow HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Record the first price silently, send one email with the old and new price to the selected buyer when the price changes, and send nothing when the page is unchanged.

Harness: [`qa/exploratory/price-watch/journey.mjs`](../../../qa/exploratory/price-watch/journey.mjs)
