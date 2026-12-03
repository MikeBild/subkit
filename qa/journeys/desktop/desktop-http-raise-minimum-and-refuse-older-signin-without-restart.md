# desktop-http-raise-minimum-and-refuse-older-signin-without-restart

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Raise the advertised Desktop minimum live and verify an older app is refused while the exact new minimum can start sign-in.  
**Who:** Desktop server operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Change the published setting and compare synthetic Desktop sign-in starts against the public descriptor and separate installation inventory.  
**Read back through:** Engine HTTP used by Desktop sign-in; independent descriptor and installation readback  
**Status:** automated · suite `launcher-desktop-http-signin-contract`

**Then (acceptance criteria):**

1. The advertised minimum updates without restart. The former version gets 426 desktop_app_outdated; the exact new minimum still redirects to confirmation. Neither start creates an installation.

Harness: [`qa/exploratory/desktop-http-signin-contract/journey.mjs`](../../../qa/exploratory/desktop-http-signin-contract/journey.mjs)
