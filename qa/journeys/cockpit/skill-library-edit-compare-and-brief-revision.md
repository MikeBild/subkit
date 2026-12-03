# skill-library-edit-compare-and-brief-revision

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Direkt bearbeiteten Skill und Vorversion vergleichen  
**Who:** Skill-Kurator und Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Anweisung ändern und Versionsblatt sowie neues Mitgliedsbriefing prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `direct-skill-library`

**Then (acceptance criteria):**

1. Alte und neue Fassung bleiben im Verlauf unterscheidbar. Das Briefing übernimmt nur die aktive Revision.

Harness: [`qa/exploratory/direct-skill-library/journey.mjs`](../../../qa/exploratory/direct-skill-library/journey.mjs)
