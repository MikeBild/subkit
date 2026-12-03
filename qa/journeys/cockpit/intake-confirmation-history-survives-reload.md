# intake-confirmation-history-survives-reload

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Bestätigungsentscheidung nach Neuanmeldung wiederfinden  
**Who:** Kurator und unabhängiges Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Einen Vorschlag bestätigen und seinen Verlauf aus einer frischen Cockpit-Sitzung mit einem zweiten Eintrag vergleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nur der bestätigte Eintrag zeigt die abgeschlossene Entscheidung samt richtiger Quelle.

Harness: [`qa/intake-decision-tranche/journey.mjs`](../../../qa/intake-decision-tranche/journey.mjs)
