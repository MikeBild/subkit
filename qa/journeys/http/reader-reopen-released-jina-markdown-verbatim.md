# reader-reopen-released-jina-markdown-verbatim

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Convert a specific Unicode URL using the shipped Jina Reader recipe and reopen the Markdown response with the heading and link intact.  
**Who:** Documentation reader  
**Given:** Signed Linux Engine, isolated Compose workspace and independent synthetic HTTP receiver.  
**When:** Run the unmodified published Jina URL-to-Markdown workflow for a Unicode page URL with a percent-encoded query.  
**Read back through:** HTTP with signed Chromium session for activation  
**Status:** automated · suite `launcher-recipe-jina-markdown`

**Then (acceptance criteria):**

1. The receiver gets the exact URL bytes and Markdown request header. Reopened execution output exactly matches the Markdown returned by that receiver.

Harness: [`qa/exploratory/package18-recipes/journey.mjs`](../../../qa/exploratory/package18-recipes/journey.mjs)
