# member-temporarily-holds-cockpit-notifications-and-resumes-delivery

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Cockpit-Benachrichtigungen vorübergehend anhalten und wieder empfangen  
**Who:** Workspace-Mitglied  
**Given:** Signierte Engine und Cockpit, zwei unabhängige Mitgliedersitzungen, ein Admin und echte Freigabeereignisse auf dem offenen Cockpit-Stream. Kein Geräte-Push oder Desktop-Banner gemessen.  
**When:** In Cockpit pausieren, Freigabeereignisse auf beiden Mitglieds-Streams vergleichen, sichtbar fortsetzen und danach die absolute Ablaufzeit über die dokumentierte API prüfen. Needs you und Audit unabhängig lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nur das pausing Mitglied erhält die Freigabe als held mit passendem Ende. Needs you behält den Eintrag. Nach manuellem Fortsetzen oder Ablauf werden neue Ereignisse wieder ohne Hold zugestellt.

Harness: [`qa/notification-pause/journey.mjs`](../../../qa/notification-pause/journey.mjs)
