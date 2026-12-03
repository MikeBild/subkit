# chat-member-save-reopen-and-revoke-personal-note-rule

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Persönliche Chat-Regel speichern, erneut öffnen und widerrufen  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Nach zweiter gleichwertiger Freigabe die angebotene Regel speichern, frisch anmelden, Regel prüfen und widerrufen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `chat-consent`

**Then (acceptance criteria):**

1. Regel bleibt persönlich und auf dieselbe Aktion begrenzt. Nach Widerruf fragt der Chat wieder; frühere Notizen bleiben erhalten.

Harness: [`qa/exploratory/chat-consent/journey.mjs`](../../../qa/exploratory/chat-consent/journey.mjs)
