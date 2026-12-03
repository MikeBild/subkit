# first-use-unknown-approver-binds-after-admin-invites

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Noch unbekannte Freigabeperson nach Einladung automatisch zuordnen  
**Who:** Neues Workspace-Mitglied und Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Unbekannte Adresse in Setup speichern. Admin lädt ein, Mitglied löst ein und meldet sich an. Unabhängig beide Übersichten und Audit lesen.  
**Read back through:** Cockpit und HTTP  
**Status:** automated · suite `first-use-approver`

**Then (acceptance criteria):**

1. Ein Mitglied speichert die Adresse ohne Einladung. Eine getrennte Admin-Einladung und der Beitritt verbinden dieselbe Wahl. Eine echte neue Freigabe erscheint für die zugeordnete Person.

Harness: [`qa/exploratory/first-use-approver-binding/journey.mjs`](../../../qa/exploratory/first-use-approver-binding/journey.mjs)
