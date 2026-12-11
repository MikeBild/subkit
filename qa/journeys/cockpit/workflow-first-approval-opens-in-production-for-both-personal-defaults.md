# workflow-first-approval-opens-in-production-for-both-personal-defaults

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Erste Freigabe eines neuen Entwurfs in Production prüfen  
**Who:** Workspace-Administrator und Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Einen Entwurf je persönlicher Umgebung und einen zweiten Mitgliedsentwurf öffnen. Die erste Vorschau mit der unabhängig gelesenen Version und Umgebung vergleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `first-time-settings`

**Then (acceptance criteria):**

1. Die erste Freigabe öffnet für beide persönlichen Vorgaben in Production. Beide Umgebungsvorschauen sind zulässig und der Entwurf bleibt nach dem Verlassen inaktiv.

Harness: [`qa/exploratory/first-time-settings/journey.mjs`](../../../qa/exploratory/first-time-settings/journey.mjs)
