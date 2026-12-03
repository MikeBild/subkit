# skill-library-author-manual-and-brief-member

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Manuellen Skill über die Bibliothek an ein Mitglied übergeben  
**Who:** Skill-Kurator und Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Skill direkt im Cockpit anlegen, Domäne über die Metadaten-API setzen und Mitgliedsbriefing öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `direct-skill-library`

**Then (acceptance criteria):**

1. Der separate CLI-Verbraucher liest exakt die angelegte aktive Anweisung für die Domäne.

Harness: [`qa/exploratory/direct-skill-library/journey.mjs`](../../../qa/exploratory/direct-skill-library/journey.mjs)
