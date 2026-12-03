# intake-stale-confirmation-does-not-archive-active-skill

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aktiven Skill vor einer veralteten Ersetzung schützen  
**Who:** Skill-Kurator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Die Quelle bei offenem Ersetzungsdialog bearbeiten und die alte Entscheidung absenden.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ein veralteter Ersetzungsvorschlag darf den bestehenden aktiven Skill weder ändern noch archivieren.

Harness: [`qa/intake-decision-tranche/journey.mjs`](../../../qa/intake-decision-tranche/journey.mjs)
