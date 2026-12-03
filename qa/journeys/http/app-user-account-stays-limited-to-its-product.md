# app-user-account-stays-limited-to-its-product

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The account SubKit creates for an app user can only run the product's own saved workflow: no other product's workflow, no new workflow, no API key.  
**Who:** App operator configuring SubKit (oidc_bearer provider and product)  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** With one verified ES256 token of the chapter's provider the app user runs a saved workflow of another product, creates a workflow draft and creates an API key, then runs the product's own workflow; a workspace admin counts API keys with a separate key before and after.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-app-user-account-stays-limited-to-its-product`

**Then (acceptance criteria):**

1. The product ceiling leaves this principal, meaning the authenticated identity, only workflow:run, execution:read and execution:abort. These apply to saved workflows with the same product_id and to its own executions." "oidc_bearer providers never issue API keys or browser sessions" (What a product caller may do)
