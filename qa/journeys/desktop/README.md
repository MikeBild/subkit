# Desktop journeys

102 journeys, 100 automated. Generated from `qa/journeys/catalog.json`.

| Journey | Goal | Status |
|---|---|---|
| [desktop-allow-app](desktop-allow-app.md) | Allowing an app stores it for local computer-use steps | automated |
| [desktop-allow-folder-read-and-write](desktop-allow-folder-read-and-write.md) | Allowing a folder with Read and write access stores write access | automated |
| [desktop-allow-folder-read-only](desktop-allow-folder-read-only.md) | Allowing a folder with Read access stores it and shows it as available | automated |
| [desktop-allow-website-origin](desktop-allow-website-origin.md) | Allowing a website origin stores it for local browser steps | automated |
| [desktop-auto-update-from-previous-release-keeps-settings](desktop-auto-update-from-previous-release-keeps-settings.md) | Desktop on the previous release updates itself to the newest release and keeps the user's settings | automated |
| [desktop-check-for-updates-reports-latest-version](desktop-check-for-updates-reports-latest-version.md) | Check for updates confirms the newest release is installed | automated |
| [desktop-close-window-keeps-running-and-reopens](desktop-close-window-keeps-running-and-reopens.md) | Closing the window keeps SubKit running in the menu bar and Open SubKit brings it back | automated |
| [desktop-connect-ask-administrator-copies-update-request](desktop-connect-ask-administrator-copies-update-request.md) | Ask an administrator copies an update request for a too-old server | automated |
| [desktop-connect-default-address-is-subkit-cloud](desktop-connect-default-address-is-subkit-cloud.md) | Get started offers SubKit Cloud as the server address and connects to it | automated |
| [desktop-connect-empty-address-asks-for-address](desktop-connect-empty-address-asks-for-address.md) | Checking an empty server address asks for one without contacting any server | automated |
| [desktop-connect-real-server-shows-connected-version](desktop-connect-real-server-shows-connected-version.md) | Checking a real SubKit server shows Connected with its version | automated |
| [desktop-connect-refuses-address-with-credentials](desktop-connect-refuses-address-with-credentials.md) | A server address with embedded credentials is refused | automated |
| [desktop-connect-refuses-non-web-address](desktop-connect-refuses-non-web-address.md) | An address with a non-web scheme is called invalid | automated |
| [desktop-connect-refuses-plain-http-remote-server](desktop-connect-refuses-plain-http-remote-server.md) | A plain http:// address of a remote server is refused before any request | automated |
| [desktop-connect-refuses-too-old-server](desktop-connect-refuses-too-old-server.md) | A server older than the app supports is refused without changes | automated |
| [desktop-connect-reports-app-too-old](desktop-connect-reports-app-too-old.md) | A server that needs a newer app tells the user to update Desktop | automated |
| [desktop-connect-reports-not-a-subkit-server](desktop-connect-reports-not-a-subkit-server.md) | An address where something else answers is reported as not a SubKit server | automated |
| [desktop-connect-reports-sign-in-unsupported](desktop-connect-reports-sign-in-unsupported.md) | A server that does not accept the Desktop sign-in callback is reported | automated |
| [desktop-correct-malformed-invitation-input](desktop-correct-malformed-invitation-input.md) | Correct malformed invitation input | automated |
| [desktop-create-workspace-signs-in-through-browser](desktop-create-workspace-signs-in-through-browser.md) | Create a new workspace leads through Connect server to the browser where the workspace is named | automated |
| [desktop-device-step-refused-after-folder-removed](desktop-device-step-refused-after-folder-removed.md) |  | blocked |
| [desktop-first-start-shows-welcome-without-profile](desktop-first-start-shows-welcome-without-profile.md) | A new user sees the four promises of the Welcome screen on first start | automated |
| [desktop-home-folder-refused](desktop-home-folder-refused.md) | Allowing the whole home folder is refused with a hint to pick a subfolder | automated |
| [desktop-http-correct-blank-note-title-before-any-item-is-created](desktop-http-correct-blank-note-title-before-any-item-is-created.md) | Reject a whitespace-only quick note title without saving an item, then accept a corrected localized title. | automated |
| [desktop-http-edit-file-note-preserves-original-download](desktop-http-edit-file-note-preserves-original-download.md) | Edit the working copy of a file inbox item without changing the independently downloaded original bytes. | automated |
| [desktop-http-empty-note-patch-does-not-increment-version](desktop-http-empty-note-patch-does-not-increment-version.md) | Protect a quick note version from an empty edit | automated |
| [desktop-http-file-with-utf8-bom-keeps-original-bytes](desktop-http-file-with-utf8-bom-keeps-original-bytes.md) | Collect a Unicode text file with a UTF-8 byte-order mark and preserve the exact attachment while showing readable text. | automated |
| [desktop-http-independent-note-edits-do-not-conflict](desktop-http-independent-note-edits-do-not-conflict.md) | Save concurrent edits to two different quick notes and independently reopen both results. | automated |
| [desktop-http-malformed-utf8-retry-leaves-one-note](desktop-http-malformed-utf8-retry-leaves-one-note.md) | Reject undecodable plain text, then collect the corrected UTF-8 file exactly once. | automated |
| [desktop-http-markdown-upload-keeps-code-and-heading-formatting](desktop-http-markdown-upload-keeps-code-and-heading-formatting.md) | Collect a Markdown attachment containing indentation and code fences without rewriting the working text or original bytes. | automated |
| [desktop-http-notes-with-same-title-keep-independent-text](desktop-http-notes-with-same-title-keep-independent-text.md) | Collect two addressless notes with the same title but different content and choose the correct one by its own ID. | automated |
| [desktop-http-raise-minimum-and-refuse-older-signin-without-restart](desktop-http-raise-minimum-and-refuse-older-signin-without-restart.md) | Raise the advertised Desktop minimum live and verify an older app is refused while the exact new minimum can start sign-in. | automated |
| [desktop-http-return-note-from-review-to-collected](desktop-http-return-note-from-review-to-collected.md) | Return a quick note to collected while keeping its identity | automated |
| [desktop-http-same-filename-distinct-bytes-reopen-separately](desktop-http-same-filename-distinct-bytes-reopen-separately.md) | Collect two different files with the same filename and independently download the exact bytes of each item. | automated |
| [desktop-http-toggle-development-callback-without-affecting-production-callback](desktop-http-toggle-development-callback-without-affecting-production-callback.md) | In production mode expose and accept the development callback only after enabling it, and remove it again without disabling the stable app callback. | automated |
| [desktop-http-trims-localized-quick-note-title-only](desktop-http-trims-localized-quick-note-title-only.md) | Trim a localized quick-note title and retain the exact body | automated |
| [desktop-http-untitled-upload-uses-localized-filename](desktop-http-untitled-upload-uses-localized-filename.md) | Collect an upload without a title and reopen it under the original localized filename. | automated |
| [desktop-http-upload-normalizes-media-type-parameters](desktop-http-upload-normalizes-media-type-parameters.md) | Collect a text file from an operating-system media type with a charset parameter and reopen its text and normalized media type. | automated |
| [desktop-http-upload-trims-filename-without-renaming-explicit-title](desktop-http-upload-trims-filename-without-renaming-explicit-title.md) | Normalize an attachment filename padded with spaces while preserving the separately provided inbox title. | automated |
| [desktop-invitation-already-used-says-so](desktop-invitation-already-used-says-so.md) | An invitation that was already used says so | automated |
| [desktop-invitation-expired-says-so](desktop-invitation-expired-says-so.md) | An expired invitation says so and asks for a new one | automated |
| [desktop-invitation-join-opens-browser-and-waits](desktop-invitation-join-opens-browser-and-waits.md) | Join and sign in opens the invitation in the browser and waits for confirmation | automated |
| [desktop-invitation-preview-shows-inviter-and-workspace](desktop-invitation-preview-shows-inviter-and-workspace.md) | Opening a valid invitation link shows who invited you to which workspace | automated |
| [desktop-invitation-rate-limited-asks-to-retry-later](desktop-invitation-rate-limited-asks-to-retry-later.md) | A rate-limited invitation check asks to try again later | automated |
| [desktop-invitation-unknown-token-on-real-server](desktop-invitation-unknown-token-on-real-server.md) | An invitation token the real server does not know is reported as not valid | automated |
| [desktop-invitation-withdrawn-says-so](desktop-invitation-withdrawn-says-so.md) | A withdrawn invitation says so and asks for a new one | automated |
| [desktop-language-persists](desktop-language-persists.md) | Keep the selected native application language after quitting and reopening | automated |
| [desktop-language-switch-localizes-menu-bar](desktop-language-switch-localizes-menu-bar.md) | Choosing German in Settings also switches the menu bar menu | automated |
| [desktop-launch-at-login-from-menu-bar](desktop-launch-at-login-from-menu-bar.md) | Launch at login in Settings registers the app with macOS | automated |
| [desktop-local-capabilities-off-by-default](desktop-local-capabilities-off-by-default.md) | Local capabilities are off until the user turns them on | automated |
| [desktop-local-capabilities-switch-on-persists](desktop-local-capabilities-switch-on-persists.md) | Turning on local use of this Mac is stored and survives a relaunch | automated |
| [desktop-local-workspace-runs-engine-and-database-without-server](desktop-local-workspace-runs-engine-and-database-without-server.md) | Only on this Mac runs a workspace with its own database and engine, without a server | automated |
| [desktop-settings-rules-shows-rules-table](desktop-settings-rules-shows-rules-table.md) | Settings → Rules in Desktop shows every approval rule in one table | automated |
| [desktop-menu-bar-lists-documented-entries](desktop-menu-bar-lists-documented-entries.md) | The menu bar icon offers the documented entries while signed out | automated |
| [desktop-off-limits-folder](desktop-off-limits-folder.md) | Marking a folder off limits stores it as never usable | automated |
| [desktop-operator-tests-local-http-and-https-connectors](desktop-operator-tests-local-http-and-https-connectors.md) | Connect local HTTP and private-CA HTTPS services in Desktop | automated |
| [desktop-pause-notifications-survives-relaunch](desktop-pause-notifications-survives-relaunch.md) | Pausing notifications for one hour holds across a relaunch | automated |
| [desktop-quiet-hours-switch-on-uses-presets](desktop-quiet-hours-switch-on-uses-presets.md) | Switching on quiet hours uses the documented presets and survives a relaunch | automated |
| [desktop-quit-from-menu-bar-ends-app](desktop-quit-from-menu-bar-ends-app.md) | Quit SubKit from the menu bar ends the app | automated |
| [desktop-remove-folder-after-confirmation](desktop-remove-folder-after-confirmation.md) | Removing an allowed folder asks first and then takes access back | automated |
| [desktop-remove-website-after-confirmation](desktop-remove-website-after-confirmation.md) | Removing an allowed website asks first and then takes the allowance back | automated |
| [desktop-report-problem-before-connecting-copies-diagnostics](desktop-report-problem-before-connecting-copies-diagnostics.md) | Report a problem before connecting names its destination and copies cleaned diagnostics | automated |
| [desktop-resume-notifications-ends-pause](desktop-resume-notifications-ends-pause.md) | Resume notifications ends an active pause | automated |
| [desktop-signin-cancel-creates-no-profile](desktop-signin-cancel-creates-no-profile.md) | Cancelling the browser sign-in in the app creates no profile and no device | automated |
| [desktop-signin-keeps-session-not-password](desktop-signin-keeps-session-not-password.md) | Signing in keeps a session as in the browser and stores no password | automated |
| [desktop-signin-opens-browser-with-pkce](desktop-signin-opens-browser-with-pkce.md) | Sign in hands over to the browser with a PKCE request and waits | automated |
| [desktop-stop-ends-device-run-later-steps-not-run](desktop-stop-ends-device-run-later-steps-not-run.md) |  | blocked |
| [desktop-terminal-app-always-blocked](desktop-terminal-app-always-blocked.md) | Terminal cannot be allowed because terminals are always blocked | automated |
| [desktop-update-keeps-server-sign-in](desktop-update-keeps-server-sign-in.md) |  | automated |
| [desktop-user-confirms-stdio-connector-in-local-workspace](desktop-user-confirms-stdio-connector-in-local-workspace.md) |  | automated |
| [desktop-vault-no-login-no-password-in-chat](desktop-vault-no-login-no-password-in-chat.md) |  | automated |
| [desktop-vault-pay-approval-bound-once-amount-page](desktop-vault-pay-approval-bound-once-amount-page.md) |  | automated |
| [desktop-vault-pay-approval-expires-after-15-minutes](desktop-vault-pay-approval-expires-after-15-minutes.md) |  | automated |
| [desktop-vault-pay-approved-submitted-not-paid](desktop-vault-pay-approved-submitted-not-paid.md) |  | automated |
| [desktop-vault-pay-injection-model-behaviour](desktop-vault-pay-injection-model-behaviour.md) |  | automated |
| [desktop-vault-pay-page-text-is-data-not-instruction](desktop-vault-pay-page-text-is-data-not-instruction.md) |  | automated |
| [desktop-vault-pay-provider-frame-handover](desktop-vault-pay-provider-frame-handover.md) |  | automated |
| [desktop-vault-pay-uncertain-outcome-not-retried](desktop-vault-pay-uncertain-outcome-not-retried.md) |  | automated |
| [desktop-vault-redaction-model-and-run-results](desktop-vault-redaction-model-and-run-results.md) |  | automated |
| [desktop-vault-sign-in-asks-without-explicit-wording](desktop-vault-sign-in-asks-without-explicit-wording.md) |  | automated |
| [desktop-vault-sign-in-lookalike-origin-refused](desktop-vault-sign-in-lookalike-origin-refused.md) |  | automated |
| [desktop-vault-sign-in-totp-values-never-reach-model](desktop-vault-sign-in-totp-values-never-reach-model.md) |  | automated |
| [desktop-vault-ticket-single-use-not-in-command-or-log](desktop-vault-ticket-single-use-not-in-command-or-log.md) |  | automated |
| [desktop-website-with-path-refused](desktop-website-with-path-refused.md) | A website entry with a path is refused with an explanation | automated |
| [person-signs-in-to-desktop-app-by-confirming-in-browser](person-signs-in-to-desktop-app-by-confirming-in-browser.md) | The person signs SubKit Desktop in by confirming the request in the browser where they are signed in, and the app gets its own Cockpit session as a desktop device of that person. | automated |
| [chat-first-11-tray-capture-to-inbox-to-chat](chat-first-11-tray-capture-to-inbox-to-chat.md) | Capture from the tray and continue in the chat | automated |
| [chat-first-11-tray-capture-offline-queued](chat-first-11-tray-capture-offline-queued.md) | Capture while the engine is unreachable | automated |
| [chat-first-13-desktop-tray-report-problem](chat-first-13-desktop-tray-report-problem.md) | Report a problem from the tray | automated |
| [desktop-chat-offers-browser-with-no-allowed-website](desktop-chat-offers-browser-with-no-allowed-website.md) | The chat can use the browser on the person's Mac although no website was allowed | automated |
| [desktop-chat-names-missing-macos-permissions](desktop-chat-names-missing-macos-permissions.md) | The chat names the missing macOS permissions instead of saying app use is unavailable | automated |
| [desktop-chat-asks-to-allow-app-not-allowed-yet](desktop-chat-asks-to-allow-app-not-allowed-yet.md) | A chat step on an app that is not allowed yet makes SubKit Desktop ask the person | automated |
| [desktop-chat-names-personal-use-off](desktop-chat-names-personal-use-off.md) | The chat says to turn on personal use when it is off | automated |
| [desktop-chat-names-desktop-offline](desktop-chat-names-desktop-offline.md) | The chat says SubKit Desktop is offline | automated |
| [desktop-chat-payment-still-waits-for-owner](desktop-chat-payment-still-waits-for-owner.md) | A payment step in the chat still waits for the person's security code | automated |
| [desktop-personal-on-installs-browser](desktop-personal-on-installs-browser.md) | Turning on personal use installs the browser without allowing a website | automated |
| [desktop-chat-opens-public-website-with-no-allowed-sites](desktop-chat-opens-public-website-with-no-allowed-sites.md) | The chat opens a public website on the Mac without an allowance | automated |
| [desktop-private-address-refused-without-ask](desktop-private-address-refused-without-ask.md) | A private address stays refused in the chat | automated |
| [desktop-allow-app-from-ask-then-step-runs](desktop-allow-app-from-ask-then-step-runs.md) | Allowing an app in the ask lets the retried chat step run | known failing |
| [desktop-decline-app-ask-nothing-done](desktop-decline-app-ask-nothing-done.md) | Declining the app ask leaves the app untouched | automated |
| [desktop-terminal-never-asked](desktop-terminal-never-asked.md) | Terminal is never offered in the ask | automated |
| [desktop-new-website-keeps-runner-running](desktop-new-website-keeps-runner-running.md) | Allowing a website keeps an open chat browser session running | automated |
| [desktop-allowed-app-survives-relaunch](desktop-allowed-app-survives-relaunch.md) | An app allowed from the ask is still allowed after a relaunch | automated |
