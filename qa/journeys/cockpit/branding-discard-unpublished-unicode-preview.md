# branding-discard-unpublished-unicode-preview

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preview and abandon an unpublished Unicode subtitle  
**Who:** Workspace branding administrator  
**Given:** Managed Cloud, signed Engine, isolated Compose project and synthetic workspace.  
**When:** Edit the subtitle locally, compare branding during the draft, reload the editor and read the saved branding again.  
**Read back through:** Cockpit and separate authenticated HTTP readback  
**Status:** automated · suite `launcher-qa14489-cockpit`

**Then (acceptance criteria):**

1. The Unicode subtitle is rendered in the local preview and abandoning it leaves the saved revision and subtitle unchanged.

Harness: [`qa/cockpit/qa14489/journey.mjs`](../../../qa/cockpit/qa14489/journey.mjs)
