# finance-investigate-failed-call-by-result-and-conversation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Fehlgeschlagenen KI-Aufruf bis zur richtigen Unterhaltung prüfen  
**Who:** Finance-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Fehlerkachel öffnen, den Grund prüfen und die dazugehörige Unterhaltung öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `usage-investigation`

**Then (acceptance criteria):**

1. Nur fehlerhafte Anfragen erscheinen mit zutreffendem Grund und richtiger Unterhaltung.

Harness: [`qa/usage-investigation/journey.mjs`](../../../qa/usage-investigation/journey.mjs)
