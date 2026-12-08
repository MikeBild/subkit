# @catalog: SubKit chat catalog

One catalog, two renderers. Each chat card the engine shows (choice, form, approval, support and the rest) is defined once here, with Zod. It renders as:

- an **A2UI v1.0 surface** in Cockpit and Desktop (`src/react`, catalog `subkit.dev/catalog/v1`);
- a **Vercel Chat SDK card** in Slack, Google Chat and Telegram (`src/channels`), with a documented fallback level per channel.

The package is source-only, like `packages/ui`. Import it through the `@catalog/*` alias (root, Cockpit, Vite and Storybook).

| Folder | Contents | Runs in |
|---|---|---|
| `src/protocol` | A2UI v1.0 Zod schemas, parse and serialize, `applyA2uiMessage` reducer, JSON Pointer, renderer functions, regex dialect | engine and web |
| `src/catalog` | Basic catalog v1 components, SubKit components, catalog definition and generated `instructions` | engine and web |
| `src/cards` | Card kinds, action ids, fallback levels, `cardToSurface` | engine and web |
| `src/channels` | `toChatSdkCard`, channel action decoding | engine only |
| `src/react` | `A2uiSurface`, the component registry, stories | web only |

## 1. Research (primary sources, checked 2026-12-05)

### 1.1 A2UI v1.0

Sources:
- Spec repository: https://github.com/google/A2UI (Apache-2.0; `versions.json` lists v1.0 as `current`). The repository now also lives at https://github.com/a2ui-project/a2ui.
- Protocol: https://github.com/google/A2UI/blob/main/specification/v1_0/docs/a2ui_protocol.md
- JSON Schemas: https://github.com/google/A2UI/tree/main/specification/v1_0/json (`agent_to_renderer.json`, `renderer_to_agent.json`, `common_types.json`, `renderer_capabilities.json`, `agent_capabilities.json`, `renderer_data_model.json`, `catalog_definition.json`)
- Basic catalog v1: https://github.com/google/A2UI/blob/main/catalogs/basic/v1/catalog.json, with the implementation guide `basic_catalog_implementation_guide.md` next to it
- Test cases: https://github.com/google/A2UI/tree/main/specification/v1_0/test/cases

Agent to renderer: every message carries `version: "1.0"`.

| Message | Meaning |
|---|---|
| `createSurface` | Creates a surface: `surfaceId`, `catalogId`, `sendDataModel`, inline `components` and `dataModel`, `metadata.extensions`. Creating an existing id is an error. A v1.0 message that carries `theme` is invalid. |
| `updateComponents` | Upserts components by `id`. A flat adjacency list where `root` mounts into the implicit `Surface`. Missing children render as placeholders (progressive rendering). |
| `updateDataModel` | Writes `value` at the JSON Pointer `path`. A missing `path` or `/` replaces the whole model, `null` deletes, and missing paths are created. |
| `deleteSurface` | Removes a surface. |
| `callRendererFunction` | Asks the renderer to run a catalog function (`functionCallId`, `callFunction` with a required `catalogId`). The renderer must answer with `rendererFunctionResponse`. |
| `agentFunctionResponse` | Answers a `callAgentFunction` from the renderer. |

Renderer to agent:

| Message | Meaning |
|---|---|
| `action` | `name`, `surfaceId`, `sourceComponentId`, `timestamp`, `context` (bindings already resolved), optional `userMessage` and `metadata`. |
| `error` | Either `VALIDATION_FAILED`, `UNALLOWED_PARENT` or `UNALLOWED_CHILD` with a `path`, or a generic code with exactly one of `surfaceId` or `functionCallId`. |
| `callAgentFunction`, `rendererFunctionResponse` | The function call round trip. |

Concepts:
- **Data binding:** `{"@path": "/x"}` is an absolute JSON Pointer (RFC 6901). Inside a template (`children: {componentId, path}`), a relative path resolves against the current item. Input components (`TextField`, `CheckBox`, `ChoicePicker`, `Slider`, `DateTimeInput`) write to the local model at once. The agent only sees the values when an `action` fires, in its resolved `context`. With `sendDataModel: true` it also gets the whole model in the transport metadata.
- **Functions:** `{"@call": "name", "args": {...}}`. The basic catalog has these functions:
  - validation: `required`, `regex`, `length`, `numeric`, `email`;
  - formatting: `formatString` (`${/path}` and `${fn(arg:…)}`), `formatNumber`, `formatCurrency`, `formatDate` (TR35 patterns), `pluralize` (CLDR);
  - other: `openUrl` (only on a user gesture), `and`, `or`, `not`, and the system function `@index`.
  - `@checks` on inputs and buttons hold the validation rules. A button with a failing check is disabled.
- **Regex dialect:** a safe subset of ECMAScript patterns, checked statically before use. Patterns may be at most 256 code points. Nested or ambiguous unbounded quantifiers, backreferences, lookbehind and named groups are refused. A value longer than 4,096 code points never matches.
- **Catalog negotiation:** the renderer sends `{"1.0": {"supportedCatalogIds": [...]}}`, optionally with `inlineCatalogs`. The agent can advertise `supportedCatalogIds` and `acceptsInlineCatalogs`.
- **Transports** (protocol section "Transport bindings"): A2UI only requires ordered delivery, message framing and a metadata channel. The spec names these bindings:
  - **AG-UI** is the standard binding;
  - **A2A** has a written extension specification;
  - **MCP** is described: messages can travel in tool calls, tool results or resource subscriptions. There is no separate binding document for v1.0;
  - SSE with JSON-RPC, WebSockets and REST are listed as further options.

Official packages (npm registry, `https://registry.npmjs.org/<name>`, checked against the repository's 14-day rule, `bunfig.toml` `minimumReleaseAge`):

| Package | Newest | Newest allowed (≥ 14 days) | Verdict |
|---|---|---|---|
| `@a2ui/react` | 0.17.0 (2026-12-01) | 0.15.0 (2026-11-02) | **Not used.** 0.16.x and 0.17.0 are too new. 0.15.0, and also 0.17.0, only export `./v0_8` and `./v0_9`; there is no v1.0 React renderer. Every version declares a peer on `zod ^3.25.76`, while this repository uses zod 4.6.7. |
| `@a2ui/web_core` | 0.17.0 | 0.15.0 | Has `./v1_0`, but it is Lit-based and needs zod 3. Not used. |
| `@a2ui/lit` | 0.17.0 | 0.15.0 | Lit, not React. Not used. |

So, as the plan's fallback says, `src/protocol` is a slim implementation of our own, built against the v1.0 JSON Schemas. `src/protocol/fixtures` holds three official test-case files from `specification/v1_0/test/cases` (Apache-2.0, © Google LLC and the A2UI authors). `schema.test.ts` runs every case in them.

### 1.2 Vercel Chat SDK

Sources:
- Repository: https://github.com/vercel/chat (MIT)
- Card docs: https://github.com/vercel/chat/blob/main/apps/docs/content/docs/cards.mdx and the API reference `docs/api/cards.mdx`
- Modals, ephemeral messages, streaming, files and testing: `apps/docs/content/docs/{modals,ephemeral-messages,streaming,files,testing}.mdx`
- Adapter docs: `apps/docs/content/adapters/official/{slack,gchat,telegram,web}.mdx`
- Feature flags per adapter: https://github.com/vercel/chat/tree/main/packages/catalog/src/adapters/official

Packages:

| Package | Version | Published | Allowed |
|---|---|---|---|
| `chat` | 4.45.0 | 2026-11-13 | yes, installed (exact pin) |
| `@chat-adapter/slack` | 4.45.0 | 2026-11-13 | yes, installed. It brings its own `@slack/web-api` ^7, next to the root's ^8. |
| `@chat-adapter/gchat` | 4.45.0 | 2026-11-13 | yes, installed |
| `@chat-adapter/telegram` | 4.45.0 | 2026-11-13 | yes, installed |
| `@chat-adapter/web` | 4.45.0 | 2026-11-13 | allowed, not installed yet (Phase C spike) |
| `@chat-adapter/state-pg` | 4.45.0 | 2026-11-13 | allowed, not installed yet (engine) |
| `@chat-adapter/tests` | 4.45.0 | 2026-11-13 | allowed but not used: it needs Vitest (`vi.fn`, peer `vitest ^5`), and unit tests here run on `bun test`. The snapshot tests use the adapters' real converters instead (see 3.2). |

API surface:
- **Cards:** `Card`, `CardText` (exported at runtime as `CardText`, not `Text`), `Fields`/`Field`, `Section`, `Divider`, `Image`, `CardLink`, `Actions` with `Button`, `LinkButton`, `Select`/`SelectOption`, `RadioSelect`, `Table` and `Chart` (pie, bar, line, area). JSX needs `jsxImportSource: "chat"`. This package uses the function syntax, so React and Chat SDK JSX never collide.
- **Actions:** `Button({ id, value })` reaches `onAction`.
- **Modals:** Slack and Teams only.
- **Ephemeral messages:** `thread.postEphemeral(user, msg, { fallbackToDM })`. Native on Slack and Google Chat, not on Telegram.
- **Streaming:** `thread.post(asyncIterable | fullStream)`. Slack streams natively; Google Chat and Telegram post and then edit. Structured chunks are `task_update`, `plan_update` and `reasoning`.
- **Files:** `files` and `attachments` on `post`. Slack and Telegram yes, Google Chat no.
- **Web adapter:** `@chat-adapter/web` speaks the AI SDK UI message stream or AG-UI, with `useChat` from `@chat-adapter/web/react`. Its card format is **"Markdown only (v1)", with buttons, selects and fields unsupported** (`packages/catalog/src/adapters/official/web.ts`). So Cockpit renders cards as A2UI `data-a2ui` parts, not as Chat SDK cards.

## 2. Capability matrix and how SubKit uses it

Legend: ✓ native · ◐ degraded · ✗ not available · → what SubKit does.

| Feature | A2UI web (Cockpit, Desktop) | Slack | Telegram | Google Chat | Chat SDK Web adapter |
|---|---|---|---|---|---|
| Rich card | ✓ catalog components | ✓ Block Kit | ◐ MarkdownV2 + inline keyboard | ✓ Cards v2 | ◐ Markdown only |
| Buttons | ✓ `Button` with `action.event` | ✓ | ◐ inline keyboard, max 8 per row, 64-byte callback data, no disabled state | ✓ | ✗ |
| Single choice | ✓ `ChoicePicker` (exclusive) | ✓ `RadioSelect` | ✗ → one button per option | ✓ radio `selectionInput` | ✗ |
| Multi choice | ✓ `ChoicePicker` (multiple) | ◐ → link to Cockpit | ✗ → link | ◐ → link | ✗ |
| Form inputs | ✓ `TextField`, `CheckBox`, `DateTimeInput`, `Slider` with two-way binding | ◐ modal only → link | ✗ → link | ✗ → link | ✗ |
| Validation before send | ✓ `@checks` (`required`, `regex`, `email`, `numeric`, `length`) | ✗ | ✗ | ✗ | ✗ |
| Tables | ✓ `DataTable` | ✓ `data_table` | ◐ ASCII | ◐ monospace text | ✓ GFM |
| Charts | ✓ `Chart` (13 types, see Figures) | ✓ `data_visualization` (pie, bar, line, area) | ◐ text table | ◐ text table | ✗ |
| Statistics | ✓ `StatTile`, `StatRow`, `Meter`, `MeterList`, `Sparkline` | ✓ fields and text | ◐ text | ✓ `decoratedText` | ✗ |
| Diagrams | ✓ `Graph`, `Timeline`, `FlowDiagram` | ◐ one line per node, table per lane | ◐ text | ◐ text | ✗ |
| Icons | ✓ `KindIcon`, `RoleIcon`, `StatusBadge` | ◐ status as a symbol (✓ ✗ ◐ ✋ ⏳ ■ ○) | same | same | ✗ |
| Reports | ✓ `Dashboard`, `report` on the result card | ◐ tiles in order | ◐ tiles in order | ◐ tiles in order | ✗ |
| Fields (key, value) | ✓ | ✓ | ✓ as text | ✓ `decoratedText` | ✗ |
| Live progress | ✓ `updateDataModel /steps/i/status` in place | ◐ edit the message | ◐ edit (≈ 1/s) | ◐ edit | ✓ `data-task` parts |
| Superseded cards | ✓ `/state = "superseded"` greys out and blocks | ◐ edit to text without buttons | ◐ edit | ◐ edit | ✗ |
| Modals | ✓ `Modal` (never for approvals) | ✓ | ✗ | ✗ | ✗ |
| Ephemeral | ✗ (per-user surfaces instead) | ✓ | ✗ | ✓ | ✗ |
| Streaming text | ✓ AI SDK UI stream | ✓ native | ◐ post and edit | ◐ post and edit | ✓ SSE |
| File uploads | ✓ composer | ✓ | ✓ | ✗ | ✗ |
| Secrets | ✓ `SecretOnce` masked, shown once | ✗ → link only, never the value | ✗ → link | ✗ → link | ✗ |
| MCP apps | ✓ `McpApp` sandboxed iframe | ✗ → link | ✗ → link | ✗ → link | ✗ |
| Catalog negotiation | ✓ `supportedCatalogIds` | engine picks the Chat SDK view | same | same | same |

### Fallback level per card kind

The levels are `native` (fully interactive), `reduced` (interactive in a simpler form), `text` (read-only text, plus a link) and `link` (title and a link to Cockpit only). They are defined in `src/cards/fallback.ts`, and the tests check that every kind and channel has one.

| Kind | Web | Slack | Google Chat | Telegram |
|---|---|---|---|---|
| choice | native | native | native | reduced (buttons) |
| multi | native | link | link | link |
| form | native | link | link | link |
| final-run | native | text (typed yes or link) | text (typed yes or link) | text (typed yes or link) |
| preview | native | native | native | text |
| result | native | native | native | text |
| status | native | text | text | text |
| explain | native | native | native | text |
| secret-once | native | link | link | link |
| support | native | reduced | reduced | reduced |

The visualisations `FlowDiagram`, `RunHistory`, `DataTable`, `Chart`, `StatTile`, `StatRow`, `Meter`, `MeterList`, `Sparkline`, `KindIcon`, `RoleIcon`, `StatusBadge`, `Graph`, `Timeline`, `Dashboard`, `EffectChips`, `DiffChips`, `AuditTimeline`, `SecretOnce`, `McpApp`, `ResultView` and `VaultItemView` have their own row each in `COMPONENT_FALLBACK`.

### Figures (charts, statistics, icons, diagrams, reports)

Each figure is defined once: a Zod schema in `src/catalog/chart.ts` or `src/catalog/viz.ts` and one component in `packages/ui`. The A2UI renderer (`src/react/viz-components.tsx`), Cockpit pages and the Chat SDK fallback (`src/channels/viz-card.ts`) all use that pair. Formatting and statistics (`formatVizValue`, `vizFormatter`, `histogramBins`, `foldSegments`, `deltaOf`, `meterLevel`) live in `packages/ui/src/lib/viz.ts` and serve web and channels alike.

| Component | Schema | Web (`packages/ui`) | Slack, Google Chat, Telegram |
|---|---|---|---|
| `Chart` pie, donut | `ChartDataSchema` | `VizChart` (recharts), more than 6 segments fold into "Other" | native pie |
| `Chart` bar, line, area, combo, stacked, horizontal | same | `VizChart`, one y-axis, ISO dates formatted by locale | native bar or line; combo becomes bar |
| `Chart` histogram, funnel | same | `VizChart`, `FunnelBars` | native bar |
| `Chart` scatter, calendar, heatmap | same | `VizChart`, `HeatGrid` | table, 20 rows and 8 columns at most |
| `StatTile`, `StatRow` | `StatSchema` | `StatTile`: value, unit, change against `previous`, sparkline, target | fields with ▲/▼ change |
| `Meter`, `MeterList` | `MeterSchema` | `Meter`: native `<meter>`, level as icon and word | text with ⚠/✗ and the level |
| `Sparkline` | `SparklineSchema` | `Sparkline` with end dot | "from … to …" |
| `KindIcon`, `RoleIcon`, `StatusBadge` | `EntityKindSchema`, `RoleSchema`, `StatusSchema` | `KindIcon`, `StatusBadge` (R9 vocabulary) | status symbol |
| `Graph` | `GraphDataSchema` | `GraphDiagram`: layered layout, cycles drawn as back edges, left to right when it fits, top to bottom otherwise | one line per node with its edges |
| `Timeline` | `TimelineDataSchema` | `SpanTimeline` (Gantt lanes and marks) or the event `Timeline` | table per lanes and per events |
| `Dashboard` | `DashboardDataSchema` | `DashboardGrid`: 1, 2 or 3 columns by container width | tiles in order |

Limits (`VIZ_LIMITS`, `GRAPH_LIMITS`): 6 series (3 for scatter), 500 categories, 3,000 points, 50 segments, 500 scatter points, 5,000 histogram values, 371 calendar days, a heatmap of 31 × 48, 2 to 5 funnel stages, 40 nodes and 80 edges per graph, 100 events and 60 spans on 20 lanes per timeline, 12 tiles per dashboard. The vocabulary names in `viz.ts` are tested against `packages/ui` so they cannot drift.

Rules from the dataviz method: never a second y-axis (two charts instead), categorical colors `--viz-1..6` in fixed order (checked for color vision deficiency in light and dark), magnitude in one blue ramp `--viz-seq-1..5`, status colors only for status. Every chart has a legend for two or more series, a table toggle, a screen-reader summary, an empty and a loading state.

The result card takes an optional `report` (`DashboardDataSchema`) and shows it below the result on every channel.

Mermaid in Markdown is not rendered: streamdown needs the `@streamdown/mermaid` plugin, which Cockpit does not load. Agents use `Graph` or `FlowDiagram` instead.

### Results (`ResultView`)

A result payload (`src/catalog/result.ts`) carries `mime`, `name` and one of `data` (inline JSON or text), `sheets` (XLS/XLSX parsed by the engine) or `file` (a reference to binary output). `detectResult` picks the view: the declared `mime` first, then the file extension, then sniffing.

| Format | Web | Slack | Google Chat, Telegram |
|---|---|---|---|
| JSON object | collapsible tree | JSON code block | same |
| Array of objects | `DataGrid`: sort, filter, virtualized, nested values as chips | table (20 rows, 8 columns) | text table |
| Numbers over time or category | chart and table in tabs | native chart and table | text |
| Scalar | formatted number, currency or date | bold text | same |
| CSV | `DataGrid` | table | text table |
| XLS, XLSX | one tab per sheet | one table per sheet (3 at most) | text tables |
| XML | collapsible tree (`DOMParser`) | XML code block | same |
| HTML | `iframe` with `sandbox=""`, `srcdoc` and a `default-src 'none'` CSP, never in the DOM | HTML code block | same |
| Markdown | `MarkdownDocument` | text | same |
| PDF | `<object>` with a blob URL, download as fallback | file line with an https download link | same |
| Image, audio, video | native elements | file line | same |
| Anything else | file tile with name, type, size and download | file line | same |

Every view has a raw mode with copy; raw text over 20,000 characters shows "show all". File URLs must be `https:`, `blob:`, a same-origin path or a media `data:` URL; `javascript:` and HTML data URLs are refused by the schema.

XLSX is parsed on the engine side with the vendored `xlsx` package that docs ingestion already uses (200 rows per sheet), so the browser ships no spreadsheet parser. CSV uses the root dependency `papaparse`.

### Vault entries (`VaultItemView`)

`VaultItemViewSchema` (`src/catalog/vault.ts`) is a strict object with public metadata only: brand, last 4 digits, expiry, IBAN last 4 and country, city, username hint, initials, TOTP flag, provider, scopes, certificate subject, issuer and expiry. It covers cards, bank accounts, API keys, logins, OAuth connections, certificates, identities, addresses and notes; `VAULT_KIND_FROM_ENGINE` maps every engine kind to one of them, and `vaultFields` lists the fields per kind for the web renderer and for `vaultChildren` (`src/channels/vault-card.ts`), which renders the masked entry in Slack, Google Chat and Telegram. A result card can carry one entry in `vault`. A password, card number, IBAN, key or token does not fit into it. The web renderer shows every secret field masked; the host passes a reveal callback through `VaultRevealProvider` (Cockpit calls `POST /v1/vault/{id}/reveal`). Revealed values stay in component state for 30 seconds, never go into the data model or an action, and a card or bank account that needs a fresh sign-in shows the `reauth` state.

## 3. How to use it

### 3.1 Engine (later; `apps/engine` is untouched here)

1. Build a card with the kind's schema: `CardSchema.parse(...)`.
2. Store its state in `chat_cards`.
3. Send it out:
   - to web clients that support `subkit.dev/catalog/v1`, emit `cardToSurface(card, labels)` as `data-a2ui` parts. Later state changes are `updateDataModel` messages, for example `cardStateUpdate(card.id, "superseded")`;
   - to channels, post `toChatSdkCard(card, channel, labels)` with `thread.post`.
4. Validate every outgoing A2UI message with `serializeAgentMessage`. If it fails, return the error to the model in the same turn.
5. Decode channel clicks with `decodeChannelAction(actionId, value)` and web actions with `validateRendererMessage`.
6. Put `catalogInstructions()` into the system prompt.

### 3.2 Web (Cockpit)

```tsx
const store = createSurfaceStore();
const parsed = parseAgentStream(jsonl);
if (parsed.ok) for (const message of parsed.value) store.dispatch(message);

<A2uiSurface store={store} surfaceId={card.id} onAction={(action, dataModel) => send(action, dataModel)} />;
```

- Keep the store outside the component (one per conversation). Inputs then survive a remount or a scroll-away.
- `onAction` receives a schema-checked `action` message with the resolved `context` and, when the surface sets `sendDataModel`, the surface's data model.
- Pass `registry` to swap or add renderers: `createRegistry(BASIC_REGISTRY, SUBKIT_REGISTRY, [entry(MyComponent, MyView)])`.
- Closed cards (any state other than `open`) keep their content, disable every control and show the state with `closed`.
- Labels come from `useI18n().t.catalog` (`packages/ui/src/i18n`).

### 3.3 Tests

- `bun test packages/chat-catalog` covers:
  - the official A2UI fixtures;
  - reducer unit and fast-check property tests;
  - the regex dialect, functions and formatters;
  - card schemas and fallback coverage;
  - instructions;
  - Chat SDK snapshots: `cardToBlockKit` for Slack, `cardToGoogleCard` for Google Chat, and for Telegram the real `TelegramAdapter.postMessage` request against a stubbed `fetch`, including the 64-byte `callback_data` budget.
- `bun run storybook:test` runs the stories in `src/react`: progressive rendering, superseded cards, two-way binding across a remount, validation and every catalog component.
