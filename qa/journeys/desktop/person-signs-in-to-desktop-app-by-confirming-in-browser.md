# person-signs-in-to-desktop-app-by-confirming-in-browser

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The person signs SubKit Desktop in by confirming the request in the browser where they are signed in, and the app gets its own Cockpit session as a desktop device of that person.  
**Who:** Desktop user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** The desktop app opens GET /v1/identity/desktop-login/start (PKCE S256, subkit://callback); the person's signed-in browser session opens the confirmation page and posts approve; the app exchanges the code with its verifier at POST /v1/identity/desktop-session without a cookie; the new session reads whoami and GET /v1/cockpit/installations; the person's browser session lists its installations; a separate admin key reads the audit log; the Engine log is checked independently.  
**Read back through:** Engine HTTP API (desktop sign-in routes without a cookie, the person's browser session, admin reader key)  
**Status:** automated · suite `launcher-person-signs-in-to-desktop-app-by-confirming-in-browser`

**Then (acceptance criteria):**

1. Starts a desktop sign-in and redirects to the confirmation page." (line 29); "GET and POST /v1/identity/desktop-login/confirm | The person in the browser | Shows the confirmation page and takes the decision." (line 30); "POST /v1/identity/desktop-session | The desktop app, without a cookie | Exchanges the sign-in code for a Cockpit session." (line 31); "Returns installations with every installation of the person." (line 32)
