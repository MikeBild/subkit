# installed-cockpit-member-replaces-revoked-bookmark

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Widerrufene Cockpit-App-Adresse durch einen neuen Bereich ersetzen  
**Who:** Workspace-Mitglied  
**Given:** Zwei isolierte self-hosted Stacks im selben Chromium-Profil. Normales Cockpit A und App A teilen die Origin. B ist eine separate Origin und dient als Kontrolle. Native OS-Installation und Standalone-Fenster waren durch die Browser-Richtlinie blockiert.  
**When:** Im normalen Cockpit die Installation widerrufen, das alte Lesezeichen neu öffnen und über das Workspace-Menü einen neuen App-Bereich anlegen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der neue Bereich öffnet denselben Workspace mit demselben Mitglied. Das alte Lesezeichen bleibt nach dem Ersatz abgemeldet.

Harness: [`qa/exploratory/installed-cockpit-lifecycle/journey.mjs`](../../../qa/exploratory/installed-cockpit-lifecycle/journey.mjs)
