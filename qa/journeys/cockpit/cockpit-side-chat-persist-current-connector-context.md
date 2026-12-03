# cockpit-side-chat-persist-current-connector-context

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Im Seitenchat zum richtigen gleichnamigen Objekt fragen  
**Who:** Cockpit-Operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Für jeden gleichnamigen Connector einen Seitenchat starten und die gespeicherten Beiträge unabhängig öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cockpit-object-context`

**Then (acceptance criteria):**

1. Beide Chats speichern die jeweilige Objekt-ID und Referenz in separaten Gesprächen.

Harness: [`qa/exploratory/cockpit-object-context/journey.mjs`](../../../qa/exploratory/cockpit-object-context/journey.mjs)
