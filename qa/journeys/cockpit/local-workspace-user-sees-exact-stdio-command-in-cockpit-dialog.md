# local-workspace-user-sees-exact-stdio-command-in-cockpit-dialog

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** See exactly which program, arguments, environment variable names and folder SubKit will run before I allow a local MCP server, and know that nothing runs before I do.  
**Who:** Desktop user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open the stdio connector in the Cockpit (/cockpit/connectors/{id}), read the banner, choose "Allow", read the approval dialog, then choose "Allow" in the dialog.  
**Read back through:** Cockpit in Chromium (Playwright), Engine HTTP API for setup and readback  
**Status:** automated · suite `launcher-local-workspace-user-sees-exact-stdio-command-in-cockpit-dialog`

**Then (acceptance criteria):**

1. The confirmation dialog shows the full command: program, arguments, names of the environment variables and working folder." "SubKit starts a command only after a person has confirmed it. The chat and the Cockpit may enter a command, but they do not start it.

Harness: [`qa/lib/stdio-journey.mjs`](../../../qa/lib/stdio-journey.mjs)
