# intake-reject-preserves-unrelated-proposal

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nur den abgelehnten Inbox-Vorschlag schließen  
**Who:** Kurator und zweiter Beitragender  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Vorschlag A im Cockpit ablehnen und den Vorschlag von B unabhängig erneut öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A erhält eine Ablehnung und B bleibt unverändert prüfbar.

Harness: [`qa/intake-decision-tranche/journey.mjs`](../../../qa/intake-decision-tranche/journey.mjs)
