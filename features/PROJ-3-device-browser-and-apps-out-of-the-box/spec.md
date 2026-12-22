# PROJ-3: Browser and app use in SubKit Desktop work out of the box

With personal use on, the chat can use the browser on the person's Mac right away, asks on the Mac before it uses an app that is not allowed yet, and names what is missing instead of saying that control is unavailable.

## User stories

- As a person who turned on personal use in SubKit Desktop I want the chat to use the browser on my Mac without allowing each website first, so that I can ask it to compare shop offers right away.
- As that person I want SubKit Desktop to ask me before the chat uses an app I have not allowed, so that I decide on my own Mac which apps it may use.
- As that person I want the chat to tell me what is missing when it cannot act on my Mac, so that I can fix it in one step.

## Acceptance criteria

- AC-1: With personal use on and no allowed website, the install decision returns `true`, so SubKit Desktop installs the browser. Proof: test apps/desktop/src/shared/local/browser-install.test.ts#installs as soon as personal use is on, even with no allowed site
- AC-2: A device with personal use on and no allowed website lists `browser` under its personal capabilities, and the chat turn contains `browser_open`. Proof: test apps/engine/src/tests/journeys/device-browser-and-apps-out-of-the-box.journey.test.ts#the chat offers browser tools although no website was allowed
- AC-3: A website added while SubKit Desktop runs is sent to the running runner as a `sites` message, and no second runner process is created. Proof: test apps/desktop/src/main/runner-host.test.ts#a new site reaches the running runner without a restart
- AC-4: On a chat step for an app that is not allowed yet, the runner sends `ask_app` to the desktop app and the step waits for the answer. After a yes the same step goes on; after a no, or without an answer in time, it returns `outside_allowance`. Proof: test apps/engine/src/tests/journeys/device-browser-and-apps-out-of-the-box.journey.test.ts#an app that is not allowed yet makes the desktop ask the person, and the step waits for the answer
- AC-5: A workflow step on an app that is not allowed returns the plain refusal and sends no ask. Proof: test apps/desktop/src/runner/computer/driver-ask-app.test.ts#a workflow step never asks and keeps the plain refusal
- AC-6: An app on the keep-out list or a blocked app such as Terminal is never asked about. Proof: test apps/desktop/src/runner/computer/driver-ask-app.test.ts#an app on the keep-out list is never asked about; test apps/desktop/src/shared/local/computer-allowances.test.ts#never asks about a blocked app such as Terminal
- AC-7: When the Mac lacks Accessibility or Screen Recording, the chat turn offers no computer tool and its device status note names both permissions. Proof: test apps/engine/src/tests/journeys/device-browser-and-apps-out-of-the-box.journey.test.ts#the chat names the missing macOS permissions instead of saying app use is unavailable
- AC-8: When personal use is off, the chat turn offers no device tool and its device status note says to turn personal use on. Proof: test apps/engine/src/tests/journeys/device-browser-and-apps-out-of-the-box.journey.test.ts#with personal use off, the chat says to turn it on
- AC-9: When SubKit Desktop is offline, the chat turn offers no device tool and its device status note says to open SubKit Desktop. Proof: test apps/engine/src/tests/journeys/device-browser-and-apps-out-of-the-box.journey.test.ts#with SubKit Desktop offline, the chat says to open it
- AC-10: A turn on a messaging channel gets no device status note. Proof: test apps/engine/src/conversations/tools/device-tools/device-tools-entry.integration.test.ts#a messaging channel turn gets no device note

## Edge cases

- A private address or a website on a non-default port stays refused in personal use unless the person allowed it; there is no ask for websites.
- The app ask reads the app's signed identity on the Mac and never trusts the bundle id the runner sent; an app whose identity cannot be read is not added.
- An ask for the same app is shown once at a time.
- An engine older than this change still accepts the refusal, because the code stays outside_allowance and only the detail changes.

## Out of scope

- Paying, sending, deleting and entering credentials, which still need the person.
- Automating the native desktop journeys in qa/journeys/desktop; they wait for the Engine sign-in fixture of #1566.

## Open questions

- None.
