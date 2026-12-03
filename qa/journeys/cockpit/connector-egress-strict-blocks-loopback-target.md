# connector-egress-strict-blocks-loopback-target

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Loopback-Ziel eines Connectors mit striktem Egress sperren  
**Who:** Workspace administrator  
**Given:** Isolated signed release instance, synthetic workspace and identities, local receiver and verified teardown.  
**When:** Einen freigegebenen Workflow mit isoliertem Loopback-Ziel vor, während und nach striktem Egress ausführen und die Empfängerbelege vergleichen.  
**Read back through:** Signed Linux CLI, Cockpit session, public HTTP and loopback receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Im strikten Modus wird keine Anfrage zugestellt. Im permissiven Modus funktioniert dieselbe Bindung wieder.

Harness: [`qa/exploratory/connector-boundaries/journey.mjs`](../../../qa/exploratory/connector-boundaries/journey.mjs)
