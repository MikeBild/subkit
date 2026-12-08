# ADR 001: Chat cards with server state, AI SDK UI message stream as an opt-in adapter

Status: accepted for the engine (05.12.2026). The cockpit migration follows in Phase C.

## Context

- Chat questions (`conversation_elicitations`) had no state a client could rely on. A new question cancelled every open one, but the old card stayed clickable and the click came back as `elicitation_already_resolved` (plan 1.2, finding 6).
- A double click ran two respond requests. A reload showed only the pending question, never the cards that were replaced or had expired.
- A review pause stored its question only in the stream event. After a reload, the cockpit's `chatApproval` found no question and showed no card (plan 1.2, finding 7).
- An answer to a question without a tool call was bound to the newest call of the same tool (`service/elicit.ts`), so it confirmed an unrelated earlier call.
- The custom SSE contract in `conversations/streaming.ts` (`text_delta`, `tool_call_*`, `elicit_request`, `data_part`, …) is consumed by the cockpit, the desktop app, the CLI and the journeys.

## Decision

1. **`chat_cards` is the server state of every card.**
   - States: `open` → `fulfilled` | `superseded` | `expired` | `cancelled`. Only `open` accepts an action.
   - A card for a question has the same id as its elicitation. A trigger on `conversation_elicitations` keeps the card state in step on every write path:
     - pending → open
     - resolved → fulfilled
     - timeout → expired, with the reason
     - cancelled because a new question replaced it → superseded, with `superseded_by`
     - any other cancelled → cancelled
   - Cards without a question (the support status) are written by the engine directly.
2. **`POST /v1/conversations/{id}/cards/{card_id}/act` is the one write path for a click.**
   - The click first claims the card (`acting_since`), then runs the action.
   - The same action again, or a second click while the first still runs, returns the stored result with `replayed: true`. A different action on a closed card returns `409` with the card's code: `card_superseded`, `card_expired`, `card_cancelled` or `card_already_answered`. `details.card` carries the current card.
   - The old routes `/elicitations/{id}/respond` and `/tool-calls/{id}/respond` stay one version as adapters. They keep their contract and send `Deprecation: true` plus a `Link` to the act route.
3. **Every pause stores its question.** A card without a question falls back to the summary. Answers are bound only through `tool_call_id`.
4. **Typed answers.** A typed reply that answers the one open card is still refused with `409 pending_elicitation_blocked`. `details.typed_answer` now carries the answer, so any client applies it with one act call. Without an open card, “ja” is an ordinary message.
5. **Stream: AI SDK UI message stream (`ai` 7.0.184) as an adapter, not a replacement yet.**
   - `conversations/ui-message-stream.ts` maps `TurnEvent` to `UIMessageChunk`:
     - text → `text-*`
     - tool calls → dynamic `tool-*`
     - cards and `elicit_request` → `data-card` (id = card id, so a later state replaces the part in place)
     - A2UI messages → `data-surface`
     - activity → transient `data-activity`
   - `GET /v1/conversations/{id}/stream?format=ui-message` resumes all card states through `createUIMessageStreamResponse`. Without the parameter, the classic stream sends the same cards as `data_part` / `card`, and the current cockpit keeps working.
   - The live turn routes (`messages`, `act`) keep the classic SSE for now. Switching them costs one parameter once `useChat` with a custom transport lands in the cockpit.
6. **Support from the chat (Phase C2).**
   - The agent tool `report_problem` opens a `support` card. It is a confirm question of kind `support_report` and carries the problem, the context (conversation, turn, error code, run, workflow, agent) and redacted diagnostics.
   - `send` files the request through `submitFeedback` with the card id as report id, so a repeat never files twice. It lands as an intake item of category `support` and opens a `status` card (sent → in progress → answered).
   - `POST /v1/support/requests/{intake_item_id}/replies` (`intake:write`) moves the status forward and delivers the answer as a message in the same conversation (`author: "support"`).

## Consequences

- One contract and one Zod schema (`ChatCard`) cover the cockpit, the desktop app and the messaging channels. Clients validate the card once at the boundary (`data-card` / `data_part`), and the card flow becomes a transition table without React. Workshop rules: typescript / ts-runtime-validation, react / react-reducer, design-patterns / pattern-observer-state.
- The trigger keeps the card in step even on the many direct writes to `conversation_elicitations`. Its cost is a second, metered row per question.
- The cockpit still has to move from `elicitationId` to `card.id` (they are equal for questions) and render `superseded` / `expired` cards greyed out with their reason.
- Open questions:
  - Replies from a central SubKit support tenant into a customer's own engine need a channel across instances. Candidates are the `subkit-support-*` workflows, or a webhook that calls the reply route with a scoped key.
  - When should the live routes switch to the UI message format, together with the move from `/stream` replay to a live tail?
