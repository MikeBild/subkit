# cli-retire-active-profile-and-continue-in-surviving-workspace

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aktives CLI-Profil entfernen und mit dem verbleibenden Workspace weiterarbeiten  
**Who:** CLI-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Aktives North löschen, Auswahl mit unkonfiguriertem Default prüfen und den Fall ohne Default separat wiederholen.  
**Read back through:** Signierte CLI und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cli-profile-workspaces`

**Then (acceptance criteria):**

1. Löschen entfernt nur das lokale Profil. Der verbleibende Workspace bleibt auswählbar oder wird der aktive Eintrag, wenn er allein übrig bleibt.

Harness: [`qa/exploratory/cli-profile-workspaces/journey.py`](../../../qa/exploratory/cli-profile-workspaces/journey.py)
