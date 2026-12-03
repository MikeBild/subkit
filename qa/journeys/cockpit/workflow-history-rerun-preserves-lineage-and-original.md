# workflow-history-rerun-preserves-lineage-and-original

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Workflow-Ausführung erneut starten und Original bewahren  
**Who:** Workflow-Betreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Rerun in Cockpit starten; Original und neuen Lauf einschließlich Versions-/Elternbezug unabhängig lesen.  
**Read back through:** Cockpit, HTTP und Release-CLI  
**Status:** automated · suite `workflow-history`

**Then (acceptance criteria):**

1. Neuer Lauf behält Eingabe und ursprüngliche Workflow-Version, verweist auf das Original und verändert dessen Ausgabe und Audit nicht.

Harness: [`qa/exploratory/workflow-history/cases.mjs`](../../../qa/exploratory/workflow-history/cases.mjs)
