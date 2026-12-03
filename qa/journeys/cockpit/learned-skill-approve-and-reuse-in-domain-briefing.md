# learned-skill-approve-and-reuse-in-domain-briefing

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Freigegebene Praxis im passenden Briefing nutzen  
**Who:** Skill-Kurator und Mitglied  
**Given:** Deterministische Vorschläge über die öffentliche Intake-API. Automatische Kandidatenerzeugung und Modellanwendung blieben ungeprüft.  
**When:** Inbox-Skill bestätigen, als neues Mitglieds-Browserprofil erneut öffnen und CLI-Briefing abrufen.  
**Read back through:** Cockpit, CLI und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Aktiver Skill ist erneut lesbar und seine genaue Regel erscheint im passenden Domänenbriefing.

Harness: [`qa/exploratory/learned-skills/journey.mjs`](../../../qa/exploratory/learned-skills/journey.mjs)
