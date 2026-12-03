# runbook-copy-exact-markdown

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Originales Runbook-Markdown bytegenau kopieren  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Zum Markdown-Modus wechseln, kopieren, Clipboard und Quellabruf vergleichen und zur gerenderten Ansicht zurückkehren.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `runbook-reading`

**Then (acceptance criteria):**

1. Quelltext, HTTP, Markdown-Ansicht und Clipboard stimmen bytegenau überein. Rückwechsel stellt Rendered und Contents wieder her.

Harness: [`qa/runbook-reading/journey.mjs`](../../../qa/runbook-reading/journey.mjs)
