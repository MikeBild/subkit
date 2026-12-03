# operator-inspect-and-cancel-signed-email-approval

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Signierte E-Mail-Freigabe prüfen und bewusst abbrechen  
**Who:** Workspace-Betreiber  
**Given:** Gmail-Zustellung blockiert: kein freigegebener Gmail-Connector, null Provider-Versuche und null Inbox-Belege. Signierte lokale Registrierung ist keine E-Mail-Zustellung.  
**When:** Im Cockpit den exakten Gmail-Entwurf prüfen und mit fokussiertem Cancel per Enter abbrechen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Dialog schließt; keine aktive Version, Berechtigung, Ausführung oder E-Mail-Quittung.

Harness: [`qa/exploratory/signed-registration/journey.mjs`](../../../qa/exploratory/signed-registration/journey.mjs)
