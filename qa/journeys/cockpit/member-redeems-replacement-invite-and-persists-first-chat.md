# member-redeems-replacement-invite-and-persists-first-chat

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Mit Ersatz-Einladung erstmals beitreten und eigenen Chat speichern  
**Who:** Workspace-Mitglied  
**Given:** Getrennte Chromium-Kontexte, signierte Engine, lokaler synthetischer OIDC-Provider mit PKCE und Offline-Chat. Kopierbarer Einladungslink ohne Mail-Transport.  
**When:** In People die Einladung derselben ausstehenden Person ersetzen. Den neuen Link in einem frischen Browser über das Arbeitskonto einlösen. Im Cockpit eine erste Nachricht senden und das gespeicherte Gespräch erneut lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der neue Link führt Rowan in den vorgesehenen Workspace unter der vorhandenen Mitglieds-ID. Die erste Nachricht und Antwort bleiben im eigenen Gespräch gespeichert.

Harness: [`qa/exploratory/member-invitation-replacement/journey.mjs`](../../../qa/exploratory/member-invitation-replacement/journey.mjs)
