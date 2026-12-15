# repository-owner-reopen-only-private-owned-github-repositories

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen only private repositories owned by the authenticated GitHub user, excluding public and collaborator repositories.  
**Who:** Repository owner  
**Given:** Signed standalone Linux Engine in local workspace mode on Managed Cloud, isolated release Compose PostgreSQL, filesystem object storage and loopback synthetic receiver.  
**When:** Run the published List my repos workflow with its configured connector and default scope.  
**Read back through:** HTTP with a signed local workspace session for activation  
**Status:** automated · suite `launcher-recipe-github-owned`

**Then (acceptance criteria):**

1. The request preserves the private and owner filters and reopens only the private owned repository.

Harness: [`qa/exploratory/package18-recipes/journey.mjs`](../../../qa/exploratory/package18-recipes/journey.mjs)
