# chat-member-delete-selected-conversation-preserving-sibling

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ausgewählten Chat dauerhaft löschen und den ähnlich benannten Chat behalten  
**Who:** Workspace-Mitglied  
**Given:** Signierter Linux-Engine v12.1.6, Chromium, synthetisches Mitglied und gebündelter Mock für Modellantworten. Isolierte Testdaten, kein Slack.  
**When:** Zwei ähnlich benannte Chats anlegen. Den Entwurf öffnen, im Menü Löschen wählen und den Dialog für genau diesen Chat bestätigen.  
**Read back through:** Cockpit Chat und unabhängige HTTP-Abfragen  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nach Bestätigung ist genau der ausgewählte Chat aus der Liste entfernt und nicht erneut abrufbar. Der andere Chat bleibt mit unverändertem Verlauf verfügbar.

Harness: [`qa/exploratory/chat-delete/journey.mjs`](../../../qa/exploratory/chat-delete/journey.mjs)
