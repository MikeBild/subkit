# UI-2: Typed yes completes the single open card

A typed "ja" answers the one open card, also for save and authority cards, instead of starting a new round with the agent. This resolves the customer bugs F024 and F029, where "ja, speichern" had no effect and every card showed a processing state at once. Since the approval model of 2026-12-07 a typed yes ("ja", "yes", "passt", "los", "mach") on the one open final-run card is the one confirmation of a creation, like a click; UI-24 holds those criteria.

Target: Principles; Chat

## User stories

- As a workspace member I want to type "ja" instead of clicking, so that I can confirm a card from the keyboard.
- As a workspace member I want only the card I decided to show that it is processing, so that the other cards stay usable.

## Acceptance criteria

- AC-1: A typed yes while exactly one save card is open is routed to that card, and the agent does not ask a second time. Proof: test apps/engine/src/conversations/tests/approval-typed-yes.test.ts#a typed yes is routed to the one open save card instead of asking again
- AC-2: A typed "ja" names the one open card and its answer, and the card act then sets the card to "fulfilled". Proof: test apps/engine/src/tests/journeys/chat-card-binding.journey.test.ts#a typed ja names the one open card and its answer, which the card act then applies
- AC-3: A typed "ja" without an open card is stored as an ordinary message and changes no card state. Proof: test apps/engine/src/tests/journeys/chat-card-binding.journey.test.ts#a typed ja without an open card is an ordinary message and decides nothing
- AC-4: An answer to a question without a tool call never confirms an older call of the same tool; that call stays open. Proof: test apps/engine/src/tests/journeys/chat-card-binding.journey.test.ts#a question without a tool call never confirms an older call of the same tool
- AC-5: A yes that repeats the offered action, such as "ja, speichern", counts as a yes for the open card. Proof: test packages/shared/src/typed-reply.save-phrases.test.ts#a yes that repeats the offered action counts as a yes
- AC-6: A yes with a condition reaches the agent as a message and answers no card. Proof: test packages/shared/src/typed-reply.save-phrases.test.ts#a yes with a condition still reaches the agent as a message
- AC-7: An approval that needs a link is answered with its buttons only, and a typed yes leaves it open. Proof: test packages/shared/src/typed-reply.test.ts#an approval that needs a link is answered with its buttons only
- AC-8: Only the card being decided shows its processing state. Proof: test apps/cockpit/src/features/chat/ui/card-busy.test.tsx#only the card being decided shows that its decision is processing
- AC-9: While one card is decided, every other open card shows no processing label and stays enabled. Proof: test apps/cockpit/src/features/chat/ui/card-busy.test.tsx#while another card is decided the other card waits without claiming to process

## Edge cases

- With two open cards a typed "ja" answers neither. With two open final-run cards SubKit asks once which card is meant, and the pick confirms only that card (#1170).
- A typed "nur speichern" or "only save", and a bare "speichern" or "save", only save the draft: nothing is turned on and no run starts (#1170).
- A form that asks for a secret refuses typed text, so the secret is never stored as a message.

## Out of scope

- A typed yes that confirms the final run in Slack, Google Chat, Telegram, MCP and the CLI. Until 14.11.1 a typed yes there only saves the draft; see UI-24.

## Open questions

- None.
