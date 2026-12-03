# setup-personal-me-preserves-existing-workspace-pair-policy

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Persönliche Auswahl ändern und Zwei-Personen-Prüfung beibehalten  
**Who:** Workspace-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Nach API-gestützter Einrichtung persönlich Me wählen und eine Freigabe mit zwei getrennten Konten durchführen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `setup-pair-policy`

**Then (acceptance criteria):**

1. Die persönliche Wahl verändert die Workspace-Richtlinie und deren Audit nicht. Zweite Freigabe bleibt für die Ausführung erforderlich.

Harness: [`qa/exploratory/setup-pair-policy/journey.mjs`](../../../qa/exploratory/setup-pair-policy/journey.mjs)
