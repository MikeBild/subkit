# first-time-task-uses-personal-environment-on-create

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aufgabe in der persönlich gewählten Umgebung anlegen  
**Who:** Workspace-Administrator und Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Als Admin und Mitglied mit unterschiedlichen persönlichen Vorgaben je eine neue Aufgabe im Cockpit anlegen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `first-time-settings`

**Then (acceptance criteria):**

1. Cockpit wählt je Konto die persönliche Umgebung vor und die Aufgabe speichert diese beim Anlegen.

Harness: [`qa/exploratory/first-time-settings/journey.mjs`](../../../qa/exploratory/first-time-settings/journey.mjs)
