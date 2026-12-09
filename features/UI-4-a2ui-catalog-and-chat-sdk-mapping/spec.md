# UI-4: A2UI catalog and Chat SDK mapping

Every chat card kind is defined once in `packages/chat-catalog` as an A2UI v1.0 surface. The web renderer draws it with the `@ui` components, and the Chat SDK mapping turns the same card into Slack, Google Chat and Telegram messages.

Target: Chat

## User stories

- As a workspace member I want the same card in the Cockpit and in Slack or Telegram, so that I can decide wherever I am.
- As a SubKit developer I want one schema per card kind, so that a new kind renders on every surface.

## Acceptance criteria

- AC-1: Every card kind lists a sample, actions with a way out where it decides, and a fallback per channel. Proof: test packages/chat-catalog/src/cards/cards.test.ts#every kind has a sample, actions with an escape where it decides, and a fallback per channel
- AC-2: Every sample parses, and an invalid card is rejected. Proof: test packages/chat-catalog/src/cards/cards.test.ts#samples parse and invalid cards are refused
- AC-3: Each card kind becomes one valid surface keyed by the card id. Proof: test packages/chat-catalog/src/cards/cards.test.ts#becomes one valid surface keyed by the card id
- AC-4: Superseding a card writes "/state" and "/supersededBy" into its surface. Proof: test packages/chat-catalog/src/cards/cards.test.ts#superseding a card writes /state and /supersededBy
- AC-5: The catalog instructions generated from the schemas contain the name of every kind and component. Proof: test packages/chat-catalog/src/cards/cards.test.ts#are generated from the schemas and name every kind and component
- AC-6: Every official A2UI v1.0 test case passes in both directions, agent to renderer and renderer to agent. Proof: test packages/chat-catalog/src/protocol/schema.test.ts#official A2UI v1.0 test cases
- AC-7: The output for each card kind on Slack, Google Chat and Telegram equals its committed snapshot. Proof: test packages/chat-catalog/src/channels/to-chat-sdk-card.test.ts#toChatSdkCard snapshots
- AC-8: Every Telegram button fits the 64-byte callback_data limit. Proof: test packages/chat-catalog/src/channels/to-chat-sdk-card.test.ts#every Telegram button fits the 64-byte callback_data limit
- AC-9: A secret never appears in the output for any channel. Proof: test packages/chat-catalog/src/channels/to-chat-sdk-card.test.ts#a secret never reaches any channel
- AC-10: A closed card keeps its content in a channel but shows no buttons. Proof: test packages/chat-catalog/src/channels/to-chat-sdk-card.test.ts#closed cards keep their content but offer no buttons
- AC-11: A foreign or malformed channel action is rejected. Proof: test packages/chat-catalog/src/channels/to-chat-sdk-card.test.ts#foreign and malformed actions are refused
- AC-12: The web renderer shows a superseded card as superseded. Proof: story packages/chat-catalog/src/react/A2uiSurface.stories.tsx#Superseded
- AC-13: A form input shows the typed value after the surface is mounted again. Proof: story packages/chat-catalog/src/react/A2uiSurface.stories.tsx#InputSurvivesRemount
- AC-14: A form submit button stays disabled until every field check passes. Proof: test packages/chat-catalog/src/cards/cards.test.ts#form submit carries every field check so the button stays disabled until valid

## Edge cases

- A surface rendered progressively, components before data, converges to the same surface as a complete one.
- An unsafe regular expression in a validation is an expression error, and a value longer than the limit never matches.

## Out of scope

- Sending cards to real Slack or Telegram workspaces; the mapping is checked with the Chat SDK test utilities.

## Open questions

- None.
