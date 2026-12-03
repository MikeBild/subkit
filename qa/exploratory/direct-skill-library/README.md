# Direct Skill library lifecycle replay

From the QA root on Linux x86_64, install QA Playwright with `npm ci --prefix qa`, or set `QA_PLAYWRIGHT_MODULE` to a compatible existing module. The launcher needs Docker Compose, Chromium and a GitHub connection that can verify and download the signed release. Run `qa/exploratory/direct-skill-library/run.sh`.

The replay provisions a fresh loopback-only signed v12.1.6 stack and uses two synthetic participants. The curator creates, edits, archives and restores through Cockpit. The public metadata API adds the domain tag required for agent briefings. The collaborator reads new signed CLI briefings, independently fetches the public skill history, and opens a fresh Cockpit session. The runner prints its evidence directory and verifies cleanup of its Compose resources.

For confirmed discrepancies, use the [QA issue publisher](../../cloud/README.md#confirmed-product-issue-bridge) and its anonymous evidence verifier.

## Explicit skill mention and Usage

Run `bash qa/exploratory/direct-skill-library/run.sh usage` on managed Linux.
The released Cockpit creates two synthetic skills and sends a normal chat by
selecting one skill from the visible `@` picker. A fresh browser session opens
the target Usage row and checks the same stored conversation ID and visible
prompt. The authenticated conversation filter independently confirms that the
sibling has no reference. The bundled offline model replies without
`load_skill`, which keeps this path distinct from the existing tool-load check.
The runner writes screenshots and a normalized readback in its evidence
directory and removes its isolated Compose project.
