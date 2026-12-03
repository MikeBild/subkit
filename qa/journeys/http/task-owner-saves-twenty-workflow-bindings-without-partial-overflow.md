# task-owner-saves-twenty-workflow-bindings-without-partial-overflow

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zwanzig Workflow-Bindungen speichern und beim Überschreiten erhalten  
**Who:** Aufgabeninhaber  
**Given:** Managed Cloud Linux with a signed engine, isolated Compose workspace and 21 synthetic workflow drafts.  
**When:** Aufgabe mit 19 Bindungen anlegen, auf 20 erweitern und anschließend die 21. Bindung zur selben Revision hinzufügen.  
**Read back through:** HTTP with independent administrator HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An owner can save twenty distinct workflow bindings. The Engine rejects a twenty-first with 400 bad_request and a separate admin session reads the same revision and bindings. Saving creates no run.

Harness: [`qa/task-criterion/journey.mjs`](../../../qa/task-criterion/journey.mjs)
