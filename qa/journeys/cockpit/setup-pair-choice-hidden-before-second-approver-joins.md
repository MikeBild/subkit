# setup-pair-choice-hidden-before-second-approver-joins

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zweite prüfende Person in Setup einladen  
**Who:** Workspace-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Als einziger berechtigter Prüfer die Settings-Setup-Auswahl öffnen und die Einladung vorbereiten.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `setup-pair-policy`

**Then (acceptance criteria):**

1. Setup bietet die namentliche Vorbereitung für zwei Personen an. Die Richtlinie wechselt erst nach Einlösung der Einladung.

Harness: [`qa/exploratory/setup-pair-policy/journey.mjs`](../../../qa/exploratory/setup-pair-policy/journey.mjs)
