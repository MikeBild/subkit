# weekly-run-digest-approve-fixed-recipient-after-held-preparation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Prepare the stock weekly operations digest and approve its observed sender and recipient for one run.  
**Who:** Operations reviewer  
**Given:** Signed v12.1.6 Engine and Cockpit on an internal-only network. Synthetic sender and recipient. No email delivery or schedule dispatch. The earlier bounded HTTP delivery is supplemental.  
**When:** Set the stock schedule input, run preparation in Cockpit, inspect Fixed delivery and grant one run.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Held preparation reads workspace history, shows the scheduled sender and recipient in Cockpit, and permits a one-run grant while all writes remain held.

Harness: [`qa/exploratory/official-origin-review/weekly-preparation.mjs`](../../../qa/exploratory/official-origin-review/weekly-preparation.mjs)
