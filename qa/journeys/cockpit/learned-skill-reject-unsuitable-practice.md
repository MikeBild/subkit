# learned-skill-reject-unsuitable-practice

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ungeeigneten Skill-Vorschlag ablehnen  
**Who:** Skill-Kurator und Mitglied  
**Given:** Deterministische Vorschläge über die öffentliche Intake-API. Automatische Kandidatenerzeugung und Modellanwendung blieben ungeprüft.  
**When:** Inbox-Vorschlag in Cockpit ablehnen und Katalog sowie Briefing als Mitglied prüfen.  
**Read back through:** Cockpit, CLI und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ablehnung bleibt gespeichert und erzeugt keinen aktiven Skill oder Briefing-Inhalt.

Harness: [`qa/exploratory/learned-skills/journey.mjs`](../../../qa/exploratory/learned-skills/journey.mjs)
