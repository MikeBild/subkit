# skill-library-archive-and-restore-reviewed-snapshot

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Archivierten Skill aus geprüfter Fassung wiederherstellen  
**Who:** Skill-Kurator und Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Skill abschalten, Briefing prüfen, bestätigte Version v2 wiederherstellen und neu öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `direct-skill-library`

**Then (acceptance criteria):**

1. Archivierung entfernt den Skill aus dem Briefing. Wiederherstellung bringt denselben Skill mit der früheren Anweisung zurück.

Harness: [`qa/exploratory/direct-skill-library/journey.mjs`](../../../qa/exploratory/direct-skill-library/journey.mjs)
