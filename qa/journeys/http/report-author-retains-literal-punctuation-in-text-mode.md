# report-author-retains-literal-punctuation-in-text-mode

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Render a text-only delivery note and reopen its literal punctuation while the HTML mode control escapes it.  
**Who:** Report author  
**Given:** Managed Cloud Linux, signed v12.1.6 Engine, synthetic identities and isolated Compose resources.  
**When:** Render a text-only delivery note and reopen its literal punctuation while the HTML mode control escapes it.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Text mode preserves literal punctuation and the default HTML mode escapes it in the independently reopened run.

Harness: [`qa/exploratory/people-delivery-and-history/journey.mjs`](../../../qa/exploratory/people-delivery-and-history/journey.mjs)
