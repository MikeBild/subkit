# PROJ-6: One browser profile per person

SubKit keeps one browser profile per person, workspace and device. Every chat works in its own tab of that profile. Whoever signs in to a website once stays signed in for the next chat. Until now every chat started with an empty profile, so SubKit was signed out everywhere, every time.

## User stories

- As a person I want to sign in to a website once, so that SubKit does not hand over for the same sign-in in every chat.
- As a person with two chats I want each chat to stay on its own page, so that they do not disturb each other.
- As a person I want to end every sign-in at once, so that I decide how long SubKit has access.

## Acceptance criteria

- AC-1: All chats of a person in a workspace on a device send commands with the same `p…` part of the `partition`. Another person, workspace or device never sends it. Proof: test apps/engine/src/conversations/core/device-tools/catalog.test.ts#chats of one person share a profile and keep a tab each, a task has its own; test tests/e2e/browser-handover.e2e.test.ts#the person signs in on the card
- AC-2: Every chat works in its own tab. A step of one chat never returns or changes the page of another chat. Proof: test apps/desktop/src/runner/browser/tabs.test.ts#every chat keeps its own page; test apps/desktop/src/runner/browser/tabs.test.ts#a pop-up that closes during a read never shows the page of another chat
- AC-3: After a change of tabs an element reference is only used when the page is the same as in the last snapshot of that chat. Otherwise the step fails with `page_changed` and asks for a new snapshot. Nothing is clicked. Proof: test apps/desktop/src/runner/browser/tabs.test.ts#a reference of a page that changed meanwhile clicks nothing
- AC-4: When the browser was closed meanwhile, the runner opens the last address of the chat again. Element references from before are refused with `page_changed`. Proof: test apps/desktop/src/runner/browser/tabs.test.ts#a browser that was closed meanwhile gets the last address again
- AC-5: “Stop” in one chat closes the tab of that chat. The tabs of other chats stay. When the tab does not close in time, the whole browser is ended, because stopping always wins. Proof: test apps/desktop/src/runner/browser/tabs.test.ts#stopping one chat closes its tabs only; test apps/desktop/src/runner/browser/tabs.test.ts#a tab that does not close in time ends the browser
- AC-6: What the person typed during a handover stays hidden in the answers of every chat of the profile. After a handover screenshots of every chat of the profile cover all fields. Proof: test apps/desktop/src/runner/browser/actions-private.test.ts#what was typed in one chat stays hidden in every chat of the person
- AC-7: The websites a step may reach come from the step itself, also while the person controls the page. A page outside of them does not open. Proof: test apps/desktop/src/runner/browser/actions.test.ts#a takeover may reach the websites of its own step, not those of the step before
- AC-8: Settings offer “Sign out everywhere”. It ends the browser and deletes every profile on the device, after a confirmation that names the consequence. Proof: test apps/desktop/src/main/browser-host.test.ts#signing out everywhere deletes every profile and keeps the browser
- AC-9: Task runs send `t-<task>` and keep a profile of their own per task. A scheduled run never uses the sign-ins of the chats. Proof: test apps/engine/src/conversations/core/device-tools/catalog.test.ts#chats of one person share a profile and keep a tab each, a task has its own
- AC-10: Buying, sending and signing in with the vault show the confirmation card as before. Being signed in allows no additional step. Proof: test apps/engine/src/conversations/tools/device-tools/device-tools.integration.test.ts#ask → confirm → dispatched
- AC-11: Profiles of single chats from earlier versions are deleted when they were not used for 30 days. Proof: test apps/desktop/src/main/browser-host.test.ts#only profiles of single chats that were unused for 30 days are removed
- AC-12: The `partition` still fits the format an older SubKit Desktop accepts, so every chat keeps a profile of its own there, as before. Proof: test packages/shared/src/device/browser.test.ts#a chat is a tab in the profile of its person, any other partition is a profile

## Design

| Part | Decision |
|---|---|
| Name | The `partition` of a command is `p<16 hex>-c<conversation>`. The first part is a hash of workspace, person and device. The protocol does not change. An older Desktop reads the whole text as one profile. |
| Tabs | The runner knows the tab of each chat by its target id. Commands run one after the other, so only one chat acts at a time. The runner changes to the tab before a step. |
| References | A change of tabs makes the references of the browser tool invalid. The runner takes a silent snapshot and compares it with the last one of the chat up to the referenced element. |
| Pop-ups | A new tab belongs to the chat that was active when it appeared. When a pop-up closes and the browser shows the tab of another chat, the runner returns to the last open tab of the acting chat. |
| Limit | At most eight tabs of chats stay open. The oldest is closed first and gets its address again when it is needed. |
| Ending | A page that is stopped may still be saving its sign-in. The runner ends the browser tool, asks Chrome itself to close, waits at most 400 ms and then ends it. |

## Security review

| Risk | Decision |
|---|---|
| A page steers SubKit in one chat to act in an account the person signed in to for another chat | Accepted within limits. The websites of a chat still come from the request of the person, a step that buys, sends or signs in needs a confirmation, and page text is never an instruction. The person can end all sign-ins. |
| One chat reads the page of another chat | Refused by AC-2 and AC-3. The runner checks the active tab before every step and, while pop-ups can close, before every read. |
| Typed values appear in another chat | AC-6. Values are kept in memory only, per profile, and are gone when SubKit Desktop ends. |
| Another person on the same Mac account uses the profile | The profile is bound to workspace, person and device. Files are readable for the macOS user only, as before. |
| A scheduled run acts in signed-in accounts without the person | Refused by AC-9. |
| Cookies on disk | The profile lies in the data folder of the app with mode 0700, as the profiles of single chats did. It now lives longer, which is why AC-8 exists. |
| A shared cart | Stated in the documentation. Two chats that shop at the same website share the cart, as two tabs of any browser do. |

## Edge cases

- A website keeps the sign-in only until the browser closes: the person signs in again after a pause of 15 minutes.
- “Sign out everywhere” while a step runs: the step fails, and the next one starts with an empty profile.
- The person signs out on the website: this holds for all chats.

## Out of scope

- Using the profile of the person’s own Chrome.
- Several profiles per person, such as private and work.

## Open questions

- None.
