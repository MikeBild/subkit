# cli-switch-active-profile-route-colliding-workflow

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aktives CLI-Profil bei gleichen Workflow-Namen sicher wechseln  
**Who:** CLI-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** North → South → North per profile use wählen und denselben Workflow in frischen CLI-Prozessen lesen.  
**Read back through:** Signierte CLI und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cli-profile-workspaces`

**Then (acceptance criteria):**

1. Bei gleichem Workflow-Namen und Slug liefert jede aktive Auswahl die Daten des zugehörigen Workspaces.

Harness: [`qa/exploratory/cli-profile-workspaces/journey.py`](../../../qa/exploratory/cli-profile-workspaces/journey.py)
