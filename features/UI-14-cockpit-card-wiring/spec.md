# UI-14: Cockpit card wiring and chat hooks

The Cockpit chat reads card state from the engine through domain hooks in the chat feature and decides cards only through the act route. Flow and approval steps become a reducer with unit tests, and the old review dialog gives way to one inline approval card.

Target: Principles; Chat

## User stories

- As a workspace member I want the card in the Cockpit to show the state the engine holds, so that a reload or a second tab never shows a stale button.
- As a workspace member I want to save and switch on a workflow in one card, so that I do not pass through a dialog cascade.

## Acceptance criteria

- AC-1: `useCardState` returns the card state from `GET /v1/conversations/{id}/cards` as a `LoadState`, and a card in state "superseded" shows no enabled button. Proof: journey chat-first-04-superseded-card-not-clickable
- AC-2: A click on a card action sends exactly one `POST /v1/conversations/{id}/cards/{card_id}/act`, and a double click shows one effect. Proof: journey chat-first-04-double-click-has-one-effect
- AC-3: A reload in the middle of a turn shows the open card again with its question, and answering it saves the workflow. Proof: journey chat-first-04-reload-mid-turn-resumes-card
- AC-4: The approval card offers "Save only", "Save and switch on" and "Describe differently", and no modal dialog opens from the chat.
- AC-5: Bounds from the probe run are adopted into the approval card, and the card shows them before saving.
- AC-6: An internal action such as adjusting the bounds is sent as an action event and never appears as a user message in the transcript.
- AC-7: The card reducer has a unit test for every transition between open, fulfilled, superseded, expired and cancelled.

## Edge cases

- A card answered in Slack shows as resolved in the Cockpit within 5 seconds of the stream event.
- With the stream disconnected, card buttons are disabled and the card shows the reconnect state.

## Out of scope

- Replacing TanStack Query for other server data.

## Open questions

- None.
