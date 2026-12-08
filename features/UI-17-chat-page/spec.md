# UI-17: Chat page: list, conversation and details

The chat page shows the conversation list, the conversation column and the details panel. The composer has focus when the app opens, and every decision that waits for the person appears as one card; a new creation asks once, on its final-run card.

Target: Chat

## User stories

- As a workspace member I want to switch between conversations without losing context, so that I can work on several things in parallel.
- As a workspace member I want a details panel with what a conversation created, so that I can pick it up again later.

## Acceptance criteria

- AC-1: The composer has focus when the chat opens. Proof: test apps/cockpit/src/app/chat-page-journey.test.tsx#focus, groups, pin moves
- AC-2: The conversation list groups conversations into Pinned, Waiting for you, Today, Yesterday, This week and Older, and each item shows its title, a mini flow chain, the time and markers for waiting, pinned and team.
- AC-3: The item menu offers rename, pin, share with team or make private, hide and delete, and a pinned conversation moves to the group Pinned. Proof: journey chat-first-06-conversations-list-switch-pin-share; test apps/cockpit/src/app/chat-page-journey.test.tsx#pin moves to Angeheftet; story apps/cockpit/src/features/chat/ui/conversation-list.stories.tsx#SelectAndPin
- AC-4: A link to a deleted conversation shows a message with a way back to the list. Proof: journey chat-first-06-deleted-conversation-link-offers-way-back
- AC-5: The empty state shows the heading for a new task and three starter cards with a flow chain and a short note.
- AC-6: The first turn with the GitHub starter shows the final-run card with the probe result as a table, and "Save and run now" saves the workflow, turns it on, runs it once and lists it in Workflows (#1170). Proof: journey chat-first-01-first-turn-github-starter-saved-and-run
- AC-7: A failed probe keeps the card usable with "Describe differently". Proof: journey chat-first-01-first-turn-probe-fails-card-stays-usable
- AC-8: A Gmail login requested in a card opens inline, and after connecting the chat continues by itself to the final-run card without a typed message. Proof: journey chat-first-02-gmail-oauth-inline-same-card
- AC-9: A cancelled Gmail login leaves the card open and usable. Proof: journey chat-first-02-gmail-login-cancelled-card-stays-usable
- AC-10: The details panel shows the sections Created, To continue, Refers to, Origin and Related.
- AC-11: The composer accepts attachments by button, drag and drop and paste, dictation, the model choice, @-mentions, send and stop.

## Edge cases

- At 390 pixels width the list and the details open as panels over the conversation column.
- The draft is saved automatically before the final-run card, but nothing is turned on or run before the one confirmation. Its journey is chat-first-draft-saved-automatically-before-final-run.

## Out of scope

- Conversation search across workspaces.

## Open questions

- None.
