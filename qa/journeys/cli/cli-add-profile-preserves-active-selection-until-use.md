# cli-add-profile-preserves-active-selection-until-use

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Add a CLI profile, see that it is active, and switch back explicitly  
**Who:** CLI-Betreiber  
**Read back through:** CLI  
**Status:** automated · suite `cli-profile-local` · [#510](https://github.com/MikeBild/subkit/issues/510)

**Then (acceptance criteria):**

1. Adding a profile makes it active and the CLI says so.
2. An explicit `subkit profile use` switches back to the earlier profile.
