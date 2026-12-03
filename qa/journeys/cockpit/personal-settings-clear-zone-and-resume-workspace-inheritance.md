# personal-settings-clear-zone-and-resume-workspace-inheritance

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Restore inherited time zone after clearing a personal override  
**Who:** Workspace administrator  
**Given:** Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.  
**When:** Clear a previously saved personal time zone, then confirm the original notification schedule uses the workspace time zone in a fresh Cockpit session.  
**Read back through:** HTTP and fresh Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Clearing a previously selected personal zone restores the workspace time zone in fresh Cockpit and preserves the work-hours schedule. The Notifications quiet interval is the complement of the configured work interval.

Harness: [`qa/exploratory/settings-round3/journey.mjs`](../../../qa/exploratory/settings-round3/journey.mjs)
