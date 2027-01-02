# Keyboard-only Cockpit operator regression

On managed Cloud Linux install Playwright with `npm ci --prefix qa`, then run
`QA_CHROMIUM_EXECUTABLE=/usr/bin/chromium bash qa/exploratory/keyboard-cockpit/run.sh`.
Optional `QA_PLAYWRIGHT_MODULE` selects an existing installation and
`QA_RELEASE_CACHE` selects a published asset cache. The runner prints its
evidence directory and tears down its own Docker project.

The harness verifies signed v12.1.6 release assets and the running engine
identity. It seeds one synthetic Inbox note and an unused connector through
the public API. Fixture authentication uses the released public form
programmatically. Each tested goal starts on its recorded Cockpit route. Browser
interactions use keyboard commands. Chromium's Accessibility domain reads the
actual focused element's accessible role and name. Public readbacks verify
fixture identity, note persistence and preservation after cancellation. The
English locale and light color preference are explicit and actual theme
attributes are recorded.

The reviewed inventory includes CLI file-delete cancellation and API/CLI
catalog lifecycle checks. This shard covers keyboard Inbox navigation,
note entry and cancellation of the Cockpit connector deletion dialog.

Two cases report a product failure while the Cockpit keeps the person from the
goal. Enter on a focused Inbox entry must open it; the harness tries Space only
to diagnose the failure. Adding a note needs a control on the Inbox; the case
walks the whole focus ring and lists the controls it found.

The Ctrl+J side-panel case was retired after #1090 removed the panel and its
trigger. Its focus-return check required that specific trigger. The connector
deletion case continues to verify keyboard focus after dialog cancellation.

[Reviewed journey inventory](../../coverage/reviewed-end-user-journeys.v1.json) ·
[Keyboard navigation and side panel](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/find-your-way-in-the-cockpit.en.md) ·
[Add and open Inbox notes](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/collect-ideas-and-turn-them-into-knowledge-or-skills.en.md) ·
[Connector confirmation in the released Cockpit](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/cockpit/src/features/connectors/ui/connector-edit.tsx)
