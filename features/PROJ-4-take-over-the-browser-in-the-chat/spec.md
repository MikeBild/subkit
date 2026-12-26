# PROJ-4: Take over the browser from the chat

When SubKit needs the person in the browser, for example to sign in, the live page opens in the side panel of the chat. The person clicks, types and scrolls there, in SubKit Desktop and in the web Cockpit, and hands the page back. SubKit then takes a new snapshot of the page and continues.

## User stories

- As a person whose task needs a sign-in I want to use the page right in the chat, so that I do not need a second window or a remote desktop.
- As a person away from my computer I want the same in the web Cockpit, so that my task does not wait until I am back.
- As a person who types a password there I want nobody but my own device to be able to read it, so that I can do it without worry.

## Acceptance criteria

- AC-1: During a `browser.handover` command in SubKit Desktop the side panel shows the page, and a click, typed text and a scroll change the page in the browser.
- AC-2: In the web Cockpit the side panel shows the page to the person who owns the device and the conversation, and a click, typed text and a scroll return a new image of the changed page.
- AC-3: Input is refused with `not_ready` until the first image of this takeover was shown.
- AC-4: Another person, an API key, a delegated token, a signed-out session and a closed or finished takeover each receive 404 or 403, and no image.
- AC-5: The engine only relays sealed messages: a test password typed in the web Cockpit appears in no request body, database row, log line, audit entry, event or model input in readable form.
- AC-6: A message that was changed, repeated or reordered is dropped by the device and does not reach the page.
- AC-7: When the connection of the web Cockpit drops, the command keeps waiting, the panel shows “Reconnect”, and no input is sent again after the reconnect.
- AC-8: “Done, continue” ends the takeover, closes the local image stream, and the tool result says that the person handed back, without any page content. SubKit needs a new snapshot before its next step.
- AC-9: A new chat message and “Stop” both end the takeover, and later input is refused.
- AC-10: While the person is in control, a browser command of SubKit returns `person_in_control` without touching the page, and no image is taken for SubKit.
- AC-11: With an older SubKit Desktop the panel shows the status, the steps and the hint to hand back on the device, and no controls.
- AC-12: After a takeover, however it ended, a snapshot of the page shows a placeholder where the person typed, and the returned page address contains no credentials, fragment or sensitive query value.
- AC-13: When a task run hands over, the chat of that run shows the live page, and the live view link of SubKit Desktop opens that chat.
- AC-14: The panel names the reason for the handover. It says “Your turn” only once an image is shown, and “Opening the page” until then.
- AC-15: A page that stands still sends a single image. A chat that opens the panel after that image still shows it.
- AC-16: Without a first image SubKit Desktop reconnects after 10 seconds, three attempts in total, and then ends the takeover with `handover_unavailable`.
- AC-17: A handover that reaches its deadline ends with `handover_timed_out`. It is never reported as stopped by the person.
- AC-18: A search or comparison on public pages needs no handover, even when the page shows a “Sign in” link.

## Security

| Asset | Threat | Decision |
|---|---|---|
| Typed text, page images | Read in the engine, a proxy, a log or a crash report | The web Cockpit and the device agree on a key per takeover (ECDH P-256, HKDF, AES-256-GCM). The engine relays sealed messages and holds them in memory only. |
| Same | An engine that actively swaps the keys | Not covered. The engine also serves the Cockpit code, so it stays trusted for active attacks. The documentation says so. |
| Input | Repeated, reordered or moved to another takeover | Direction, command id and a rising counter are bound to every sealed message. |
| Typed text after the takeover | Read back by SubKit from a form field or the page address | The device remembers what the person types, in memory only. Meanwhile it asks the page only for the kind, the place and the length of the focused field, never for a value, because answers of the browser tool also appear in the local image stream. It hides passwords, codes, numbers, addresses and user names everywhere, and plain words where they stand alone, so that search results stay readable. Text in a field of unknown kind counts as a password. After a correction by mouse in a field that is gone before the next step, the device knows only the typed parts. Very long text, in one field or over many, is hidden everywhere up to a limit and beyond it only where it stands alone. Screenshots mask every field. It removes credentials, fragments and sensitive query values from addresses. The handover itself returns no page content. |
| Hidden text in a control | The placeholder takes the place of “Delete” or “Pay” and the control looks harmless | A control whose name or address contains the placeholder always asks, and the approval says that the effect is unclear. A cookie dialog that contains it gets no shortcut. |
| Takeover | Use by another person or a script | Browser session of the person who owns the device and the conversation, CSRF header, and a claimed `browser.handover` command. The check runs again for every request and every few seconds on an open stream, so signing out ends it. |
| Local image stream | Another program on the computer connects to the port, reads what SubKit types or sends input | The browser tool opens this stream by itself. SubKit closes it before the browser starts and checks again before every input; without a closed stream nothing is typed. It is open during a takeover only. Programs of the same macOS user are inside the trust boundary for that time, as for the browser profile. |
| Page scripts and tool messages | Leave the device with the stream | The device forwards image, size and address only and drops every other message type. |
| Navigation | Leave the allowed sites | Back and reload only. The network rules of the browser stay active. No free address field. |
| Load | A flood of images or input | One image in flight, at most 8 images per second, 400 KB per message, 60 input messages per second, one viewer per takeover. |

## Edge cases

- A second window of the same person takes over the view; the first one shows that it was replaced.
- The page opens a new tab: the view follows the active tab.
- A takeover without any viewer waits until its deadline, as today.
- More than one engine instance is alive: the web Cockpit returns `takeover_unavailable` and asks the person to continue in SubKit Desktop, because the relay lives in the memory of one instance.
- The engine restarts: both sides reconnect and agree on a new key.

## Out of scope

- Taking over native apps from the web.
- File uploads, downloads and clipboard reading during a takeover.
- Recording a takeover.

## Open questions

- None.
