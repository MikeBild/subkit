# intake-original-link-opens-correct-source

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gleichnamige Vorschlagsquellen sicher unterscheiden  
**Who:** Kurator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Den zweiten Quellenlink in der Vorschlagsvorschau öffnen und den ursprünglichen Inhalt lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Bei zwei gleichen Titeln öffnet der gewählte Link die zweite Quellidentität.

Harness: [`qa/intake-decision-tranche/journey.mjs`](../../../qa/intake-decision-tranche/journey.mjs)
