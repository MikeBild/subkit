# app-user-with-a-workspace-email-gets-a-separate-member-account

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Signing in to the app with the same email as a workspace admin gives the app user their own limited account, never the admin's.  
**Who:** Signed-in app end user (native app or portal of the app operator)  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** A verified ES256 token whose email claim (email_verified true) is a workspace admin's address runs the product workflow and then requests GET /v1/identity/users; the admin lists the users and its own entry with its own API key.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-app-user-with-a-workspace-email-gets-a-separate-member-account`

**Then (acceptance criteria):**

1. On a subject's first verified token, SubKit creates a product user. It gets the built-in member role, a placeholder address and an identity binding to the provider, issuer and product; email addresses are never linked." (What a product caller may do)
