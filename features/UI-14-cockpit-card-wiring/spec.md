# UI-14: Cockpit card wiring and chat hooks

The Cockpit chat reads card state from the engine through domain hooks in the chat feature and decides cards only through the act route. Flow and approval steps become a reducer with unit tests, and the old review dialog gives way to one inline final-run card: its main action saves the workflow, turns it on in production until revoked and runs it once.

Target: Principles; Chat

## User stories

- As a workspace member I want the card in the Cockpit to show the state the engine holds, so that a reload or a second tab never shows a stale button.
- As a workspace member I want to save, turn on and run a new workflow with one confirmation in one card, so that I do not pass through a dialog cascade.

## Acceptance criteria

- AC-1: `useCardState` returns the card state from `GET /v1/conversations/{id}/cards` as a `LoadState`, and a card in state "superseded" shows no enabled button. Proof: journey chat-first-04-superseded-card-not-clickable
- AC-2: A click on a card action sends exactly one `POST /v1/conversations/{id}/cards/{card_id}/act`, and a double click shows one effect. Proof: journey chat-first-04-double-click-has-one-effect
- AC-3: A reload in the middle of a turn shows the open card again with its question, and answering it saves the workflow. Proof: journey chat-first-04-reload-mid-turn-resumes-card
- AC-4: The final-run card offers "Save and run now" as its one main action, "Only save" and "Not now" as the alternatives and no separate "Turn on in production" button, and no modal dialog opens from the chat (#1170, #1174). Proof: journey chat-first-01-first-turn-github-starter-saved-and-run
- AC-5: The final-run card shows the environment, the effects as reads and writes, the schedule and the public connectors that move to production before the confirmation (#1170). Proof: journey chat-first-19-public-connector-promoted-with-the-final-run
- AC-6: An internal action such as "Try again" is sent as an action event and never appears as a user message in the transcript.
- AC-7: The card reducer has a unit test for every transition between open, fulfilled, superseded, expired and cancelled.
- AC-8: One click on "Save and run now" leaves the workflow active in production with one execution, and the chat shows a result card; the count of human interactions equals 1 (#1170). Proof: journey chat-first-14-final-run-card-saves-turns-on-and-runs-in-one-click
- AC-9: A card confirmed by a typed yes shows "Confirmed by your reply in the chat." (#1170). Proof: journey chat-first-15-typed-yes-confirms-the-single-final-run-card
- AC-10: A card confirmed by a workspace approval rule shows the name of the rule and offers no button (#1170). Proof: journey chat-first-16-workspace-rule-confirms-the-final-run
- AC-11: A final-run card that production cannot run yet names the blocking connector and shows "Save and run now" as unavailable (#1170). Proof: journey chat-first-14-final-run-card-blocked-in-production-changes-nothing
- AC-12: An expired card shows that nothing was changed and offers "Ask again", whose click opens a fresh card. Proof: journey chat-first-14-expired-final-run-card-asks-again

## Edge cases

- A card answered in Slack shows as resolved in the Cockpit within 5 seconds of the stream event.
- With the stream disconnected, card buttons are disabled and the card shows the reconnect state.
- After an inline OAuth sign-in the chat continues by itself; the person types nothing to resume.
- Turning a workflow on without a run (workflow page or API) shows no second run card; target 14.11.1, see UI-24.

## Out of scope

- Replacing TanStack Query for other server data.
- The engine rules that decide when a confirmation is needed; see UI-24.

## Open questions

- None.
