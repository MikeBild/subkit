# cockpit-create-and-find-task

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Create a task and find the saved task  
**Who:** Workspace member  
**Given:** Synthetic workspace on signed release binary with embedded Cockpit, Chromium, isolated services.  
**When:** Submit the task in Cockpit and read the task list independently.  
**Read back through:** Released Cockpit browser UI and public HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Nach einmaligem Absenden im Cockpit liefert die Aufgabenerstellung HTTP 201. Eine unabhängige Abfrage findet genau eine zum Auftrag passende Aufgabe.
