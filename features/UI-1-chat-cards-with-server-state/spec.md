# UI-1: Chat cards with server state and the act route

Every decision that waits for the person in a chat becomes one card whose state lives on the engine. Preparation before the final run (connector drafts, dry runs, draft saves) asks nothing, and a new creation asks exactly once, on its final-run card (UI-24). A card is open, fulfilled, superseded, expired or cancelled, and one idempotent route decides it, so a reload, a double click or a second device always sees the same card.

Target: Principles; Chat

## User stories

- As a workspace member I want each decision that waits for me to appear as one card with a clear state, so that I always know what still waits for me.
- As a workspace member I want a reload or a second click to keep the decision I already made, so that nothing runs twice.

## Acceptance criteria

- AC-1: A question in a turn opens a card, and after a reload `GET /v1/conversations/{id}/cards` lists it in state "open" with its question. Proof: test apps/engine/src/tests/journeys/chat-card-act.journey.test.ts#a question opens a card that the reload lists with its question
- AC-2: Two clicks on the same card both return 200 from `POST /v1/conversations/{id}/cards/{card_id}/act`, the second with "replayed": true, and the card state is "fulfilled" after one decision. Proof: test apps/engine/src/tests/journeys/chat-card-act.journey.test.ts#a double click decides once and both clicks see the fulfilled card
- AC-3: A new question marks the open card "superseded", and a click on the old card returns 409 with code "card_superseded". Proof: test apps/engine/src/tests/journeys/chat-card-act.journey.test.ts#a new question supersedes the open card and the old card refuses clicks
- AC-4: A click on a card past its deadline returns 409 with code "card_expired", and the card shows state "expired" with reason "prompt_expired". Proof: test apps/engine/src/tests/journeys/chat-card-act.journey.test.ts#an expired card names its reason and refuses clicks
- AC-5: The action "cancel" returns 200 and the card state becomes "cancelled". Proof: test apps/engine/src/tests/journeys/chat-card-act.journey.test.ts#cancel closes the card as cancelled
- AC-6: The old respond route returns 200 with the header "Deprecation: true" and a Link header to the act route, and the card state becomes "fulfilled". Proof: test apps/engine/src/tests/journeys/chat-card-act.journey.test.ts#the old respond route stays an adapter that closes the same card
- AC-7: An unknown card id returns 404, and an action the card kind does not offer returns 422 with code "card_action_unsupported". Proof: test apps/engine/src/tests/journeys/chat-card-act.journey.test.ts#an unknown card is not found and a status-less action is refused
- AC-8: After a reload the stream replays every card with its current state, both as classic events and as AI SDK UI message parts. Proof: test apps/engine/src/tests/journeys/chat-card-act.journey.test.ts#a reload resumes every card state from the stream
- AC-9: Every card kind that decides something offers "cancel" or "dismiss" as its way out. Proof: test apps/engine/src/conversations/cards/model.test.ts#every kind offers a way out
- AC-10: A paused review stored before a reload still renders as a card that shows its question. Proof: test apps/engine/src/conversations/tools/tests/post-execution-pause.test.ts#the stored review question survives a reload so the paused review still renders a card
- AC-11: The UI message stream sends cards, surfaces and activity as the typed data parts "data-card", "data-surface" and "data-activity". Proof: test apps/engine/src/conversations/adapters/ui-message-stream.test.ts#cards, surfaces and activity become typed data parts

## Edge cases

- A second click while the first action still runs replays the running action instead of acting again; a claim older than 2 minutes is taken over.
- The same answer given on another surface replays on a fulfilled card; a different answer on a closed card is refused with the card state.
- A card answered in a channel such as Slack shows as resolved in the Cockpit after the next stream event.

## Out of scope

- The Cockpit hooks that read the card state; see UI-14.
- Removing the old respond route; it stays an adapter for one release.

## Open questions

- None.
