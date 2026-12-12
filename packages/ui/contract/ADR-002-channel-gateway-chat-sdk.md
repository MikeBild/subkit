# ADR 002: Messaging channels through a `ChannelGateway` port on top of the Chat SDK

Status: accepted (05.12.2026). Builds on [ADR 001](ADR-001-chat-stream-and-cards.md).

## Context

- Slack, Google Chat and Telegram each had their own code in `apps/engine/src/chat/{slack,google,telegram}`: signature checks, payload parsers, Block Kit, cardsV2 and inline-keyboard renderers, modal builders, a Bot API client and three encodings of a button click (`elicit:<id>:<kind>` with a JSON envelope, `approve:<id>` / `reject:<id>`, packed Telegram `callback_data`).
- A click in a channel answered the question through `answerChatElicitation`, a second write path next to `POST /v1/conversations/{id}/cards/{card_id}/act`. A channel answer never claimed the card, so a double click or a parallel Cockpit click raced. A Cockpit answer never updated the card in Slack.
- Every channel carried its own copy of the texts on cards, its own validation of the answer and its own permission check.
- The Chat SDK (`chat` 4.45.0, `@chat-adapter/{slack,gchat,telegram}` 4.45.0, released 13.11.2026) covers transport and rendering for more platforms than we support, with cards, actions, modals, slash commands, ephemeral messages, streaming, reactions, files and typing.

## Decision

### 1. Split of ownership

| Concern | Owner |
|---|---|
| Threads ↔ conversations (`chat_sessions`), identity links, DM autoregistration, hosted ownership, intake handoff, thread visibility | Engine |
| Card state (`chat_cards`), approvals and gates, the act route, the turn fence (`withConversationTurnLock` + abort registry), RBAC, tenant isolation, audit | Engine |
| Durable inbound processing: pg-boss `chat.event` queue, retries, dedup (`chat_event_dedup`), the Telegram poller lease and offset | Engine |
| Webhook verification, payload parsing, thread ids, rendering cards to Block Kit / cardsV2 / inline keyboards, modals, ephemeral delivery, streaming, reactions, typing | Chat SDK |

### 2. The port

`ChannelGateway` (`apps/engine/src/chat/gateway.ts`) is the only type domain code sees:

- `ingest(request, sink)` verifies and normalizes a webhook into `ChatEvent`s and hands them to the sink (the pg-boss enqueue). It returns the HTTP response the platform expects.
- `send` / `update` post or edit text (update in place).
- `postCard(target, card)` / `updateCard(target, message_id, card)` render a `chat_cards` row. The row is the single source of the card; the gateway never invents state.
- `stream(target, chunks)` streams a turn.
- `acknowledge(target, message_id, state)` moves the receipt reaction of an inbound message through `received`, `done` and `failed`. The gateway picks the emoji per platform.
- `typing(target)` shows the typing indicator.
- `download(file)` fetches the bytes of an inbound attachment in the worker; `postFiles(target, files, text)` posts files into the thread.
- `features` describes what the channel supports (section 5).

The Chat SDK implementation lives in `apps/engine/src/chat/adapters/chat-sdk/*`. The `sk_cli` inbox adapter implements the same port without the SDK. Adding Teams, Discord or WhatsApp means one factory file there; no domain code changes.

### 3. One `Chat` instance per installation, tenant-scoped state

- The registry holds one gateway per `chat_workspaces` row (tenant, platform, workspace). Each gateway owns one `Chat` instance with one adapter and one `PgChatState` bound to that tenant and workspace row.
- The webhook route reads the routing key (Slack `team_id` from the body, the Telegram bot behind the secret-token header) only to pick the gateway; the SDK still verifies the signature. A body with an unknown key goes to the platform's unbound gateway, whose events feed DM autoregistration and the denial audit exactly as before.
- `PgChatState` implements the SDK `StateAdapter` on our database (table `chat_sdk_state`, migration `0052`). Every query filters by `tenant_id` and a `scope` (the workspace row); a key written for tenant A is invisible to tenant B.
- `@chat-adapter/state-pg` was evaluated (old enough under `minimumReleaseAge`). It is not used: it opens its own `pg` pool next to our drizzle client, writes tables without `tenant_id`, and skips our migrations, the tenant-filter audit and the hosted-meter registry.
- SDK `concurrency` is `"concurrent"`. The engine's turn lock is the fence; SDK locks would only add a second, weaker one. SDK message dedupe stays on as a cheap first layer; `chat_event_dedup` stays authoritative.
- SDK handlers only normalize and enqueue. Turns never run inside a webhook request or `waitUntil`, so a crash or deploy loses nothing.

### 4. Feature mapping

| Chat SDK feature | SubKit behavior |
|---|---|
| `onNewMention`, `onDirectMessage`, `onSubscribedMessage` | `ChatEvent` `mention` → dispatcher → `runConversationTurn` |
| `onAction` | Decode the catalog action id, then call `startCardAct` (the act route's service). Never a second write path |
| `onModalSubmit` (Slack) | Form and text cards open a modal; the submit calls `startCardAct` with the field values |
| `onSlashCommand` | Slack `/subkit <verb>`, Telegram `/<verb>`, Google Chat a typed `/<verb>`. One parser (`apps/engine/src/chat/commands.ts`), section 8 |
| `postEphemeral` | Private notices with `fallbackToDM: true`: identity not linked, usage, reset, status, “not your request — type /new”, validation errors, closed or expired cards, refused files |
| `thread.post(asyncIterable)` | Turn text streams as `markdown_text`, tool calls as `task_update` and the turn's preparing and composing activity as `plan_update` where `streaming` is supported. Cards, the intake handoff and result files are posted after the stream ends |
| `addReaction` / `removeReaction` | 👀 on receipt, set before the event is queued; after the turn it is swapped for done or failed (Slack ✅ / ❌, Telegram 👍 / 👎, because Telegram only allows a fixed reaction set) |
| `onReaction` | Not registered. A ✅ or ❌ on a card message is never an approval: approvals need the claim, RBAC, the version binding and the audit entry of `startCardAct`, and a reaction carries none of that. The event is dropped |
| `startTyping` | While a turn runs, renewed every 4 seconds (Telegram drops the indicator after about 5) |
| Files in | `message.attachments` travel on the queued event with the adapter's `fetchMetadata`. The worker downloads them through `rehydrateAttachment` and checks the Cockpit size limit before and after the download. Inside the turn lock, after the writer check, `storeConversationAttachment` (the core of `POST /v1/conversations/{id}/attachments`: scan, dedup, package detection, audit, link) stores and links each file; the turn's message references the linked files as `@attachment:<slug>`. A refused file gets a private notice and no reference |
| Files out | Output files of runs in the turn (`findOutputFile` on the tool results) are posted with `thread.post({ files })` where `fileUploads` is supported, else as a Cockpit link. The same gate as the download route applies: the run must be visible to the person and not sensitive |
| History (`toAiMessages`, `persistThreadHistory`) | Not used. The engine conversation is the history; the adapters run with `persistThreadHistory: false`, and `toAiMessages` would build a second copy |
| Cards (`Card`, `CardText`, `Fields`, `Actions`, `Button`, `LinkButton`, `Table`, `Chart`, `Select`, `RadioSelect`) | Only through the catalog mapping `packages/chat-catalog/src/channels/to-chat-sdk-card.ts` |
| Approvals | Section 6 |
| `chat/ai` `createChatTools` | Not wired (section 9) |
| `chat/workflow` (`requestApproval`, `buildApprovalCard`), Workflow SDK | Not used (Mike, 05.12.2026). `chat/workflow` imports the `workflow` package at load time, so even its stateless builders need the peer dependency; the engine keeps two small builders with the same shape and action ids instead (`approval-card.ts`). The engine already waits and resumes durably: runs, pg-boss jobs, the turn pause, `chat_cards` and the act route. `requestApproval` would add a second store of receipts and a second runtime |

### 5. Feature support and fallbacks

The matrix comes from `@chat-adapter/catalog` `getFeatureSupport` at runtime (`channelFeatures(platform)`), so it moves with the SDK version. On 4.45.0:

| Feature | Slack | Google Chat | Telegram | Fallback |
|---|---|---|---|---|
| Buttons | yes | yes | partial | Telegram: inline keyboard, one row per action |
| Link buttons | yes | yes | partial | Link in the text |
| Select menus | yes | yes | no | Choice as buttons |
| Tables | yes | partial | partial | ASCII table (`tableElementToAscii`) |
| Charts | yes | no | no | `chartElementToFallbackText` |
| Fields | yes | yes | yes | – |
| Modals | yes | no | no | Form and text cards: link to Cockpit, typed answer for text |
| Slash commands | yes | no | yes | Mention with the same verbs |
| Ephemeral | yes | yes | no | Telegram: DM (chats are private anyway) |
| Streaming | yes | partial | partial | Post and edit every second |
| Edit message | yes | yes | yes | – |
| Reactions | yes | yes | yes | – |
| Typing | yes | no | yes | Nothing shown |
| File uploads | yes | no | yes | Link to Cockpit |
| Scheduled messages | yes | no | no | Engine scheduler posts at the due time |

The per-card fallback level (`native`, `reduced`, `text`, `link`) stays in `packages/chat-catalog/src/cards/fallback.ts`.

What SubKit uses per channel (Google Chat runs on the engine adapter, section 7):

| Behavior | Slack | Telegram | Google Chat |
|---|---|---|---|
| Commands `new`, `status`, `run`, `support`, `help` | `/subkit <verb>` | `/<verb>` | typed `/<verb>` |
| Private notices | ephemeral | in the private chat | private message (`privateMessageViewer`) |
| Receipt and done/failed reaction | yes | yes | – |
| Typing while a turn runs | yes | yes | – |
| Streaming with task and plan updates | yes | – | – (synchronous reply) |
| Files in | yes | yes | – (the person uploads in the Cockpit) |
| Result files out | file | file | Cockpit link |
| Reactions as approvals | never | never | never |

### 6. Approvals: one gate, SDK visuals

- A `confirm` card renders with `buildApprovalCard` (engine copy of the SDK builder, no `callbackUrl`, so no receipt store). The buttons carry the SDK ids `approve` / `deny` and the card's channel ref (12 characters of base64url, within Telegram's 64-byte `callback_data`) as value.
- `onAction(["approve", "deny"])` resolves the ref to the card (`chat_card_messages`), resolves the person through `chat_identities`, and calls `startCardAct`. That service keeps RBAC (`assertConversationWriter`), the claim window, idempotency (`replayed`), the version and environment binding of approval-backed questions and the audit entry.
- Every settled act, from any surface, re-renders every channel message of that card with `buildResolvedCard` (or the catalog's closed state). An approval in Slack shows as fulfilled in Cockpit, MCP and the audit trail; an approval in Cockpit turns the Slack card into its resolved form.

### 7. Consequences

- Removed: the hand-written Slack and Telegram adapters, Block Kit and inline-keyboard renderers, verifiers and parsers, the Google Chat dialog builders, `routeChatInteraction` / `answerChatElicitation`, `validateElicitationOutput` and the `{c,o}` and `{c,e,k}` envelopes. A test lists the removed paths and fails if one comes back or is imported.
- Google Chat stays on the engine's own adapter behind the same port for now. `@chat-adapter/gchat` expects Workspace Add-on events (`chat.messagePayload`), while installed spaces send classic Chat app events. The legacy adapter renders cards through the same catalog mapping and `cardToGoogleCard`, keeps the synchronous reply (`runChatTurnSync`) and decodes clicks into the same act gate. Form, text and multi-select cards link to the Cockpit instead of opening a dialog. Switching to the SDK adapter needs the Add-on deployment; Mike decides.
- Kept and still engine-owned: pairing and the lease-based poller for Telegram (updates go through the SDK adapter's `handleWebhook` with the bot's secret header), identity links, DM autoregistration, hosted ownership, intake handoff, thread visibility, dedup, the turn lock and the public webhook URLs.
- Google Chat stays on the engine adapter (Mike, 05.12.2026). It gets the commands through the shared parser and the result-file link. It has no reactions, typing or file intake, because the engine adapter implements none of `acknowledge`, `typing` and `download`; the dispatcher skips what a gateway lacks.
- Open: which further platforms to offer (Mike decides; section 10). The status summary and the attention lines come from the engine in English.
- Workshop rules: design-patterns / pattern-ports-and-adapters (the gateway port), pattern-observer-state (card re-rendering on settle), typescript / ts-runtime-validation (catalog actions decoded once at the boundary).

### 8. Commands map onto existing operations

| Command | Operation |
|---|---|
| `new` | Drops the thread's `chat_sessions` row; the next message starts a conversation |
| `status` | `buildOperatorHealthSummary` (the MCP `get_attention` summary), answered privately |
| `run <workflow> [key=value …]` | A conversation turn that runs `run_workflow`. Its confirm gate posts the approval card from `chat_cards`, and the act goes through `startCardAct`. A direct `POST /v1/executions` would skip that card, and `invokeConversationToolDirect` refuses tenant writes |
| `support <problem>` | A conversation turn that calls `report_problem`, which posts the support card |
| `help` | The command list in the tenant's language (`apps/engine/src/chat/i18n/channel-notices.ts`) |

Without a slash or the `subkit` prefix, only a message that is exactly `new`, `reset`, `help` or `status` is a command; “New customer onboarding?” stays a chat message.

### 9. `createChatTools` stays out

Post, edit and react tools would let the model write into the thread around the dispatcher: around the rate limiter (`sendTracked`), the card store and the turn's single reply. Every such call would also need its own approval card, which adds a click to each answer without adding a decision. The turn already answers, posts cards and reacts through the gateway. If a later use case needs it, the tools are wrapped so that `requireApproval` posts an `ask_user_confirm` card from `chat_cards` and waits on `startCardAct`; the SDK's own approval store stays unused.

### 10. Adding a platform (Teams, Discord)

1. Install the `@chat-adapter/<platform>` package (old enough under `minimumReleaseAge`).
2. Add one factory next to `slack.ts` and `telegram.ts`: build the adapter, a `PlatformCodec` (`address`, `threadId`, `eventKey`, `reactions`, optional `intercept` and `decide`) and a `PgChatState` scoped to the workspace row, then return a `ChatSdkGateway`.
3. Add the platform to `INBOUND_CHAT_PLATFORMS`, `SDK_ADAPTER` and `CATALOG_CHANNEL` in `features.ts`, and hydrate the gateway in `hydrate.ts` from its `chat_workspaces` row; the webhook route picks it by routing key.

Commands, notices, reactions, typing, streaming, files, cards and approvals come from the shared gateway and dispatcher; the feature matrix comes from `@chat-adapter/catalog`. No domain code changes.
