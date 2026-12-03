# operator-distinguishes-concurrent-schedule-create-and-update-audit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zeitplananlage und konkurrierende Aktualisierung im Audit unterscheiden  
**Who:** Workflow operators  
**Given:** Managed Cloud signed v12.1.6 Engine, two separate writer identities and separate audit readback, real recurring time and synthetic inputs.  
**When:** Submit two simultaneous edits to one schedule, independently reopen both audit actions and verify the live execution.  
**Read back through:** HTTP and Chromium HTTP audit document  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Two concurrent upserts for one workflow produce a 201 created and a 200 updated response for the same schedule. The independent audit read shows the matching actor for each action. The persisted updated plan produces the genuine run.

Harness: [`qa/scheduler-recovery/journey.mjs`](../../../qa/scheduler-recovery/journey.mjs)
