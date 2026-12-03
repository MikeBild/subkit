# Chat composer file handoff

Run on Linux with Docker Compose, Chromium, Node, OpenSSL and the QA Playwright dependency installed. The runner starts a uniquely named disposable stack from the release-signed Compose file and checks the live engine binary and image identities. It sets up one disposable member using the public invite and sign-in flows. All file and conversation actions use that member. A second credential and a fresh browser context independently read the same member’s state.

```bash
npm --prefix qa ci
bun test qa/runner
bun qa/runner/cli.ts run --target main --suites chat-composer
```

The Cloud runner creates an attempt directory under `reports/runs` and prints its path. Set `QA_CHROMIUM_EXECUTABLE` when Chromium is outside its default location. The suite receipt contains the measured values, and the run retains signed release verification, HTTP receipts, screenshots, and teardown counts.

| User goal | Acceptance and independent readback |
| --- | --- |
| Receive a file in an open chat | While Cockpit is unfocused, stage a new text file through the public user route. Refocus the chat and observe the refresh and exact file chip. The API lists one pending entry and the stored bytes match. |
| Take one file out of the composer | Remove the selected Cockpit chip. Read back the remaining entry and download both original files byte for byte. |
| Send a chosen subset to a conversation | Claim two of three pending IDs in one public request. Fresh Cockpit sign-in offers the third file, and the target conversation holds exactly the two selected files. Read all three stored files. |
| Reuse a previously selected file | Re-stage an existing file after claim, then repeat the stage. The same file has exactly one pending entry, a renewed expiration and its original conversation link. The initial claim is setup for this goal. |
| Correct an outdated selection | Request a claim with one live and one previously removed ID from the same member. Expect 404 with no change to either the tray or conversation. The corrected claim serves as the positive control. |
| Recover at capacity | Fill ten slots, observe 409 `composer_full` with the ordered tray intact, remove a chip in Cockpit, and retry the exact upload to restore the count to ten. |

The report records observed order on each surface. The reference promises newest-first ordering for the pending list. It does not specify ordering for conversation attachment readback, which is checked by exact file membership. No chat model response or external account is required. [Released file handoff reference](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/reference-files-results-signals.en.md#files-for-your-next-chat-message)
