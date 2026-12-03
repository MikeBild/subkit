# first-time-job-services-personalize-chat-and-first-steps

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Erste Arbeitsschritte mit eigener Rolle und Diensten vorbereiten  
**Who:** Workspace-Administrator und Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Als Mitglied eine eigene Tätigkeit sowie Slack und Jira wählen, Chat und Erste Schritte öffnen und den Bestand unabhängig prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `first-time-settings`

**Then (acceptance criteria):**

1. Beide Oberflächen nutzen Tätigkeit und Dienste für einen Vorschlag. Die Auswahl erstellt keine Workflows oder Verbindungen.

Harness: [`qa/exploratory/first-time-settings/journey.mjs`](../../../qa/exploratory/first-time-settings/journey.mjs)
