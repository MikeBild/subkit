# skill-bulk-discard-selected-and-suppress-repeated-signal

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nur ausgewählte Skill-Vorschläge gesammelt verwerfen  
**Who:** Skill-Kurator und Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Zwei Vorschläge verwerfen und dieselbe Probe für einen verworfenen Vorschlag wiederholen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `skill-candidate-bulk`

**Then (acceptance criteria):**

1. Nur ausgewählte Vorschläge werden verworfen, ohne aktiven Skill. Dasselbe Signal erzeugt keinen neuen Vorschlag.

Harness: [`qa/exploratory/skill-candidate-decisions/bulk.mjs`](../../../qa/exploratory/skill-candidate-decisions/bulk.mjs)
