# recover-unsupported-attachment-without-changing-drafts

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nach abgelehntem Anhang mit gültigem Format fortfahren  
**Who:** Mitglied und Kurator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** RTF einreichen, Zustand kontrollieren, als UTF-8 exportieren und erneut hochladen.  
**Read back through:** HTTP und Cockpit  
**Status:** automated · suite `markdown-attachments`

**Then (acceptance criteria):**

1. Ablehnung beschädigt weder Entwurf noch bestehende Quelle; gültiger Upload erstellt genau eine neue Aufnahme.

Harness: [`qa/exploratory/intake-attachments/journey.mjs`](../../../qa/exploratory/intake-attachments/journey.mjs)
