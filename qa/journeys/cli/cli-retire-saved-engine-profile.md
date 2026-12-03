# cli-retire-saved-engine-profile

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gespeichertes CLI-Profil gezielt entfernen  
**Who:** CLI-Betreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Confirm profile delete secondary and reopen the profile list and active profile details in fresh processes.  
**Read back through:** Signierte Linux-CLI und Loopback-HTTP  
**Status:** automated · suite `cli-profile-local`

**Then (acceptance criteria):**

1. After confirming removal, only the selected saved engine disappears and the active connection survives reopening.

Harness: [`qa/cli/profile-boundaries.py`](../../../qa/cli/profile-boundaries.py)
