# cockpit-file-find-restore-via-released-guide

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Frühere Dateiversion nach der veröffentlichten Anleitung zur Wiederherstellung finden  
**Who:** Datei-Eigentümer und unabhängiges Mitglied  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Anleitung Usage → Replaced folgen und den tatsächlich sichtbaren Wiederherstellungsweg prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `launcher-cockpit-file-restore-released-guide`

**Then (acceptance criteria):**

1. Der dokumentierte Menüpfad zeigt die frühere Version und die Wiederherstellungsaktion.

Harness: [`qa/exploratory/cockpit-file-history/journey.mjs`](../../../qa/exploratory/cockpit-file-history/journey.mjs)
