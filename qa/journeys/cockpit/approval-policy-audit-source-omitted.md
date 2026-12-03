# approval-policy-audit-source-omitted

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Herkunft eines Richtlinienwechsels im Audit unterscheiden  
**Who:** Workspace-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Als Administrator pair im Cockpit abschalten und den Eintrag neben der vorherigen automatischen Aktivierung prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `setup-pair-policy`

**Then (acceptance criteria):**

1. Der dokumentierte metadata.source unterscheidet den ausdrücklichen Admin-Wechsel und die automatische Aktivierung.

Harness: [`qa/exploratory/setup-pair-policy/journey.mjs`](../../../qa/exploratory/setup-pair-policy/journey.mjs)
