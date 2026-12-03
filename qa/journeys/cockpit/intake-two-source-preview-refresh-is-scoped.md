# intake-two-source-preview-refresh-is-scoped

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eine von zwei Vorschlagsquellen aktualisieren  
**Who:** Beitragender und Kurator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Nur A bearbeiten, den Vorschlag neu erstellen und die zweite Quelle mit einem Mitglied rücklesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der Vorschlag verlangt eine erneute Prüfung, und die unberührte Quelle B behält Identität und Version.

Harness: [`qa/intake-decision-tranche/journey.mjs`](../../../qa/intake-decision-tranche/journey.mjs)
