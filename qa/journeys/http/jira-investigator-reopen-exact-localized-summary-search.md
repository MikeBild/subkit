# jira-investigator-reopen-exact-localized-summary-search

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Run the published JQL recipe with localized quoted text and a field projection, and reopen only the matching issue with the requested fields.  
**Who:** Issue investigator  
**Given:** Signed standalone Linux Engine in local workspace mode on Managed Cloud, isolated release Compose PostgreSQL, filesystem object storage and loopback synthetic receiver.  
**When:** Run the shipped JQL recipe with a quoted localized summary and a specific field projection.  
**Read back through:** HTTP with a signed local workspace session for activation  
**Status:** automated · suite `launcher-recipe-jira-jql`

**Then (acceptance criteria):**

1. The receiver gets the exact JQL text and requested field list. The saved output contains only the matching issue and its projected fields.

Harness: [`qa/exploratory/package18-recipes/journey.mjs`](../../../qa/exploratory/package18-recipes/journey.mjs)
