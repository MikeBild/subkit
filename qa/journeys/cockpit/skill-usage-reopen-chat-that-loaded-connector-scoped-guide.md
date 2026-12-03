# skill-usage-reopen-chat-that-loaded-connector-scoped-guide

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Den Chat über Usage öffnen, in dem der Assistent den Skill geladen hat  
**Who:** Skill-Kurator und Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Assistenten den Skill ohne @-Referenz laden lassen und Skill Usage in frischer Sitzung öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `skill-candidate-bulk`

**Then (acceptance criteria):**

1. Usage verlinkt genau den gespeicherten Chat, in dem dieser Skill geladen wurde.

Harness: [`qa/exploratory/skill-candidate-decisions/bulk.mjs`](../../../qa/exploratory/skill-candidate-decisions/bulk.mjs)
