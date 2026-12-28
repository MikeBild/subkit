# QA-14505 cockpit journeys

Launcher suite `launcher-qa14505-cockpit` (`qa/journeys/catalog.json`):

- `branding-keeps-signed-out-login-at-product-default`
- `branding-preserve-accessible-attribution-after-customization`
- `chat-composer-capacity-recovery-preserves-queue`
- `chat-composer-claim-only-selected-files`

```sh
bun qa/runner/cli.ts run --target main --only branding-keeps-signed-out-login-at-product-default
bun qa/runner/cli.ts run --target main --only branding-preserve-accessible-attribution-after-customization
bun qa/runner/cli.ts run --target main --only chat-composer-capacity-recovery-preserves-queue
bun qa/runner/cli.ts run --target main --only chat-composer-claim-only-selected-files
```

`local.sh` is the QA-14489 launcher shell without the CLI step. It starts one server-mode Engine from
the release pin through `qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the
runner derives it from a loopback `DATABASE_URL`), `QA_EXTERNAL_OBJECT_STORAGE_*` and the Playwright
Chromium. A missing or unreachable dependency writes a blocked verdict per selected journey and exits 77.

`journey.mjs` bootstraps one synthetic workspace and performs the steps. Every Cockpit step runs in a
fresh Chromium context (API-key sign-in), and every effect is read back through a second channel:

1. Signed-out login: a fresh signed-out login before and after the owner publishes a subtitle, the same
   login as server-rendered HTML over HTTP, a second administrator's HTTP read-back of the saved branding
   and a fresh signed-in member session that must display the subtitle.
2. Accessible attribution: the owner saves a subtitle and the `indigo` palette, a second administrator
   reads both back over HTTP and signs in fresh; the ARIA snapshot of that session must contain the
   "powered by SubKit" credit (`cockpit-branding.en.md`).
3. Composer capacity: a member stages ten files over HTTP. The eleventh answers `409 composer_full`; the
   member's second key reads the composer and `GET /v1/files`, which must not change. The member removes
   the oldest entry in the Cockpit, the same upload is retried, and both HTTP and the reloaded Cockpit
   must list ten files with the new one first.
4. Claim a selection: a member stages three files and claims two of them in one documented claim
   (`{conversation_id, ids}`). The second key reads the conversation's attachments and the composer; a
   fresh Cockpit session on the conversation must read the same two attachments and show only the third
   file in its composer.

`cases.mjs` holds the criteria and the pure verdicts. The Engine-log check is
`qa/cockpit/qa14475/verify.py`: every HTTP call the journey claims must be in the Engine log; Cockpit
requests are counted.
