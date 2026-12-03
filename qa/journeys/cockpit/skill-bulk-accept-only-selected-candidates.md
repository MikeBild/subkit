# skill-bulk-accept-only-selected-candidates

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nur ausgewählte Skill-Vorschläge gesammelt annehmen  
**Who:** Skill-Kurator und Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Zwei von fünf echten Vorschlägen auswählen und gesammelt annehmen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `skill-candidate-bulk`

**Then (acceptance criteria):**

1. Nur die zwei ausgewählten Vorschläge werden aktive Skills. Andere bleiben offen.

Harness: [`qa/exploratory/skill-candidate-decisions/bulk.mjs`](../../../qa/exploratory/skill-candidate-decisions/bulk.mjs)
