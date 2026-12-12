# UI-15: Cockpit support from the chat

The Cockpit shows the support card, the support status rail and the inbox kind "Support", and offers "Report a problem" on every error card, cancelled turn, failed run and blocked state, plus in the command palette, the account menu, the help settings and the desktop tray.

Target: Support from the chat; Shell; Collections: Inbox, Workflows, Agents

## User stories

- As a workspace member I want "Report a problem" next to every error, so that I can ask for help in one click.
- As a workspace member I want to follow my support request in the conversation and the inbox, so that I see when support answered.

## Acceptance criteria

- AC-1: A failed run card shows "Report a problem", and a click opens the support card prefilled with the run and its error code. Proof: journey chat-first-13-report-problem-from-failed-run
- AC-2: The support card shows the editable problem sentence and the chips context, diagnostics, screenshot and last error, each of which can be switched off before sending.
- AC-3: The support card offers "Send", "Edit" and "Not now"; "Send" files one support item and the card changes to the status rail with "sent".
- AC-4: The status rail shows the three steps sent, in progress and answered, and an answered request shows the reply inline with "Reply" and "Resolved".
- AC-5: The inbox lists a support request with kind "Support" and the buoy icon, and opening it navigates to its conversation.
- AC-6: Typing `/support` in the composer opens the support card for the current conversation.
- AC-7: With the chat unreachable, "Report a problem" opens the feedback dialog, which queues the report and sends it after reconnecting. Proof: journey chat-first-13-offline-feedback-queues-and-sends
- AC-8: The desktop tray entry "Report a problem" opens the same support card in the chat. Proof: journey chat-first-13-desktop-tray-report-problem

## Edge cases

- An open support request can be withdrawn, and the status rail then shows it as withdrawn.
- Replies across instances go through the existing `subkit-support-*` workflows.

## Out of scope

- A new support backend; the engine side is UI-3.

## Open questions

- None.
