# http-result-markdown-selects-first-of-two-declared-fields

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Choose the first declared Markdown output when two fields qualify.  
**Who:** Workspace member reopening run reports  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Run with two explicitly marked Markdown fields and reopen the execution as another member.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-result-markdown-contract`

**Then (acceptance criteria):**

1. When two fields are marked as Markdown, the first declared field becomes the stored report.

Harness: [`qa/exploratory/report-persistence-contract/journey.mjs`](../../../qa/exploratory/report-persistence-contract/journey.mjs)
