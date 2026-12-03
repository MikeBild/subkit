# task-provider-rework-corrects-rejected-field

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Abgewiesenes SKU-Feld im selben Aufgabenlauf korrigieren  
**Who:** Neues Workspace-Mitglied und Administrator  
**Given:** Signierte v12.1.6, Managed Cloud Linux und Chromium. Deterministischer Loopback-Modellanbieter; SKU-Prüfung ist lesend. Der geplante Fall beobachtet echte UTC-Fälligkeit. Keine Produktionsdaten.  
**When:** Teilresultat in Cockpit zurückgeben, SKU korrigieren, unabhängigen Provider und Workflow prüfen und Ergebnis bestätigen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Prüfung zeigt das abgewiesene Feld. Nach Rückgabe und Eingabekorrektur erscheint genau das neue Provider-Ergebnis im selben Lauf. Nur die Person schließt ab.

Harness: [`qa/exploratory/task-provider-review/provider.mjs`](../../../qa/exploratory/task-provider-review/provider.mjs)
