# chat-member-renew-personal-rule-and-verify-expiry

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eigene Regel in Cockpit verlängern  
**Who:** Workspace-Mitglied im Browser  
**Given:** Signierte Engine und Cockpit, lokaler OIDC-Testanbieter, deterministisches Modell und synthetische Schichtnotizen.  
**When:** In Settings › Rules Renew verwenden und Ablauf nach Reload sowie Audit unabhängig lesen.  
**Read back through:** Cockpit, HTTP und lokaler Empfänger  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die manuelle Verlängerung setzt die Laufzeit derselben Regel auf 90 Tage ab jetzt.

Harness: [`qa/exploratory/chat-consent/shift-updates.mjs`](../../../qa/exploratory/chat-consent/shift-updates.mjs)
