# chat-member-decline-or-allow-one-held-note

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Einmalig über einen Schreibvorgang im Chat entscheiden  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Ask before writing für das eigene Konto einstellen, den Notizvorgang zuerst ablehnen und danach einmal erlauben.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `chat-consent`

**Then (acceptance criteria):**

1. Ablehnen schreibt nichts. Einmal erlauben schreibt genau die angezeigte Notiz. Lesen bleibt ohne Freigabe möglich.

Harness: [`qa/exploratory/chat-consent/journey.mjs`](../../../qa/exploratory/chat-consent/journey.mjs)
