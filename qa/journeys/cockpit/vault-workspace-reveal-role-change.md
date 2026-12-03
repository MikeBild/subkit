# vault-workspace-reveal-role-change

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reveal-Recht für Workspace-Secrets nach einer Herabstufung entziehen  
**Who:** Workspace administrator  
**Given:** Isolated signed release instance, synthetic workspace and identities, local receiver and verified teardown.  
**When:** Ein Workspace-Secret als Admin offenlegen, den Admin zum Mitglied herabstufen, Cockpit neu öffnen und Reveal erneut ausführen.  
**Read back through:** Signed Linux CLI, Cockpit session, public HTTP and loopback receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nach der Herabstufung bleiben die Metadaten lesbar. Reveal wird abgelehnt. Das Audit ordnet die ursprüngliche Offenlegung dem Akteur und Eintrag zu.

Harness: [`qa/exploratory/vault-secrets/journey.mjs`](../../../qa/exploratory/vault-secrets/journey.mjs)
