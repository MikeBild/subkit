# http-operating-figures-explicit-offset-window

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Explicit ISO 8601 reporting windows with equivalent UTC and non-hour offset timestamps resolve to the same instants.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Exercise the signed Engine HTTP contract and verify the outcome using an independent session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-subscriptions-and-preferences`

**Then (acceptance criteria):**

1. Explicit ISO 8601 reporting windows with equivalent UTC and non-hour offset timestamps resolve to the same instants.

Harness: [`qa/exploratory/http-subscriptions-and-preferences/journey.mjs`](../../../qa/exploratory/http-subscriptions-and-preferences/journey.mjs)
