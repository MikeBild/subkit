# installed-cockpit-member-signout-preserves-regular-session

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** In der Cockpit-Web-App abmelden und im normalen Cockpit weiterarbeiten  
**Who:** Workspace-Mitglied  
**Given:** Zwei isolierte self-hosted Stacks im selben Chromium-Profil. Normales Cockpit A und App A teilen die Origin. B ist eine separate Origin und dient als Kontrolle. Native OS-Installation und Standalone-Fenster waren durch die Browser-Richtlinie blockiert.  
**When:** Im App-Menü von A abmelden, dieselbe App-Adresse erneut öffnen und das normale Cockpit A im selben Profil neu laden. Workspace B separat prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nur die App-Sitzung A endet. Das normale Cockpit derselben Origin behält Workspace und Mitglied. Die separate Origin bleibt als Kontrolle angemeldet.

Harness: [`qa/exploratory/installed-cockpit-lifecycle/journey.mjs`](../../../qa/exploratory/installed-cockpit-lifecycle/journey.mjs)
