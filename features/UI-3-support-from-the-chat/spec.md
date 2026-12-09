# UI-3: Support from the chat

A person reports a problem from the chat in one click. The agent tool `report_problem` prepares a prefilled, redacted support card, a click sends it as a support item in the inbox, and the support reply comes back into the same conversation. When the chat itself is unreachable, the feedback dialog queues the report and sends it later.

Target: Support from the chat

## User stories

- As a workspace member I want to report a problem from the chat with one click, so that support gets the context without me describing it again.
- As a workspace member I want the support reply in the same conversation, so that I can answer it there.
- As a workspace member I want to send feedback while SubKit is unreachable, so that the report is not lost.

## Acceptance criteria

- AC-1: `report_problem` opens one card of kind "support" in state "open", prefilled with the conversation id, the turn id and the last error code, and files no support item yet. Proof: test apps/engine/src/tests/journeys/support-from-chat.journey.test.ts#report_problem prepares a prefilled, redacted card and sends nothing
- AC-2: The action "send" files exactly one support item in the inbox whose body names the conversation id and the error code, and opens a status card; a second click returns "replayed": true. Proof: test apps/engine/src/tests/journeys/support-from-chat.journey.test.ts#send files one support item in the inbox and opens a status card
- AC-3: A support reply moves the status card to "answered" and appears as an assistant message with author "support" in the same conversation; the audit lists "support.replied". Proof: test apps/engine/src/tests/journeys/support-from-chat.journey.test.ts#the support reply moves the status forward and arrives as a message in the same conversation
- AC-4: The support status only moves forward: an update to an earlier status keeps the card at "answered". Proof: test apps/engine/src/conversations/cards/model.test.ts#support status only moves forward
- AC-5: The action "dismiss" sets the card to "cancelled" and files no support item. Proof: test apps/engine/src/tests/journeys/support-from-chat.journey.test.ts#dismiss closes the card and files nothing
- AC-6: A reply to an unknown support request returns 404. Proof: test apps/engine/src/tests/journeys/support-from-chat.journey.test.ts#a reply to an unknown request is not found
- AC-7: With the engine unreachable, the feedback dialog shows the queued notice, nothing arrives at the engine, and after reconnecting the report is sent exactly once. Proof: journey chat-first-13-offline-feedback-queues-and-sends
- AC-8: The ReportProblemButton molecule shows the "Report a problem" action. Proof: story packages/ui/src/molecules/report-problem-button.stories.tsx#Default
- AC-9: The support card kind renders its prefilled report with the actions to send and to dismiss. Proof: story packages/chat-catalog/src/react/CardKinds.stories.tsx#Support

## Edge cases

- An email address in the conversation history is removed from the drafted problem and the diagnostics.
- A second send on the same card replays the first filing instead of filing twice.

## Out of scope

- The Cockpit support card, the inbox kind "Support" and the entry points in the account menu and the tray; see UI-15.

## Open questions

- None.
