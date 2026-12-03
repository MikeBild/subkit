# app-token-failing-a-verification-rule-is-refused

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Make sure SubKit refuses an app token that fails any documented verification rule, so a forged, stale or foreign sign-in never runs the product workflow.  
**Who:** App operator configuring SubKit (oidc_bearer provider and product)  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** With the chapter's provider configuration, the app sends POST /v1/executions with tokens that each fail one rule (signing key not in the JWKS, wrong audience, expired beyond clock_tolerance_s, sub not a UUID, required claim claims.tier not member, is_anonymous true), then one valid token; a workspace admin lists the users with a separate key.  
**Read back through:** Engine HTTP API with the app user's bearer token  
**Status:** automated · suite `launcher-app-token-failing-a-verification-rule-is-refused`

**Then (acceptance criteria):**

1. If any check fails, SubKit answers 401 {"code":"unauthorized","error":"unauthorized","message":"invalid bearer token"}." (How SubKit verifies the token: signature against the JWKS, audience and algorithms, exp, iat and a sub in UUID format, every required_claims entry, anonymous subjects when reject_anonymous is true)
