# member-manage-notification-inbox

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Benachrichtigungen pausieren und den Posteingang bearbeiten  
**Who:** Workspace-Mitglied  
**Given:** Isolierter Workspace. Inbox und Pausenzustand geprüft; Push und Desktop-Banner außerhalb des Tests.  
**When:** Pause und Fortsetzung bedienen, neue und vorhandene Einträge lesen und Lesestatus prüfen.  
**Read back through:** CLI und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Einträge bleiben sichtbar, der Pausenstatus und die Lesemarkierungen sind unabhängig abrufbar.

Harness: [`qa/exploratory/notifications/journey.py`](../../../qa/exploratory/notifications/journey.py)
