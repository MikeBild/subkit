# google-chat-diagnose-disabled-api-and-retest-same-connector

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Deaktivierte Google-Chat-API erkennen und denselben Connector erneut prüfen  
**Who:** Connector-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Gespeicherten Connector bei deaktiviertem Dienst prüfen, den Hinweis lesen, Dienst in der Fixture aktivieren und ohne Credential-Wechsel erneut prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `google-chat-setup`

**Then (acceptance criteria):**

1. Connector-Test unterscheidet deaktivierten Dienst von ungültiger Anmeldung, nennt die Aktivierungsaktion und bestätigt nach der Aktivierung denselben gespeicherten Connector.

Harness: [`qa/exploratory/google-chat-setup/journey.mjs`](../../../qa/exploratory/google-chat-setup/journey.mjs)
