# desktop-http-toggle-development-callback-without-affecting-production-callback

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** In production mode expose and accept the development callback only after enabling it, and remove it again without disabling the stable app callback.  
**Who:** Desktop server operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Change the published setting and compare synthetic Desktop sign-in starts against the public descriptor and separate installation inventory.  
**Read back through:** Engine HTTP used by Desktop sign-in; independent descriptor and installation readback  
**Status:** automated · suite `launcher-desktop-http-signin-contract`

**Then (acceptance criteria):**

1. In production the dev callback starts only while enabled. Both the published allowlist and accepted callbacks change live, while stable sign-in stays available and no installation is created.

Harness: [`qa/exploratory/desktop-http-signin-contract/journey.mjs`](../../../qa/exploratory/desktop-http-signin-contract/journey.mjs)
