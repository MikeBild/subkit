# conversation-member-persist-separate-turns

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gesprächsbeiträge dauerhaft und getrennt speichern  
**Who:** Workspace-Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Mit getrennten Benutzerprofilen mehrere Gespräche beginnen und die gespeicherten Beiträge lesen.  
**Read back through:** Cockpit und öffentliche HTTP-Lesung  
**Status:** automated · suite `conversation-workspace`

**Then (acceptance criteria):**

1. Jedes Gespräch behält exakt seine eigenen Nutzer- und Assistentenbeiträge in Reihenfolge.

Harness: [`qa/exploratory/conversation-workspace/journey.mjs`](../../../qa/exploratory/conversation-workspace/journey.mjs)
