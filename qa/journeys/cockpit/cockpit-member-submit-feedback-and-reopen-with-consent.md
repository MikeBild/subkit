# cockpit-member-submit-feedback-and-reopen-with-consent

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Feedback an die Workspace-Inbox übergeben und Diagnostik steuern  
**Who:** Workspace-Mitglied und unabhängiger Inbox-Leser  
**Given:** Zwei synthetische Mitgliedskonten, Cockpit-Sitzungen, lokaler Empfänger im selben Workspace. Keine externe Zustellung.  
**When:** Feedback mit ein- und ausgeschalteter optionaler Diagnostik einreichen. Ein zweites Mitglied öffnet beide IDs im Inbox-Filter.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `cockpit-feedback`

**Then (acceptance criteria):**

1. Beide Feedbacks erscheinen einmal mit exakt gespeichertem Text und Autor. Nur die Einwilligung fügt zulässige Diagnostik ohne Query-Parameter an.

Harness: [`qa/exploratory/cockpit-feedback/journey.mjs`](../../../qa/exploratory/cockpit-feedback/journey.mjs)
