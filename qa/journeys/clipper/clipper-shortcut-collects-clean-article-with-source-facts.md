# clipper-shortcut-collects-clean-article-with-source-facts

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** With no selection, Alt+Shift+K captures the article as Markdown without navigation and recommendations, with absolute links, author and publish date, and Collect stores exactly that in the default inbox category.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** With no selection, Alt+Shift+K captures the article as Markdown without navigation and recommendations, with absolute links, author and publish date, and Collect stores exactly that in the default inbox category.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. - **A page:** the main article text as Markdown, links as absolute addresses, without navigation and recommendations.
2. It also keeps the source address, author and publish date when the page provides them.
3. On success, the popup says for example "Collected: research. Not yet admitted as knowledge or a skill." **Review in chat** starts the review right away.

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
