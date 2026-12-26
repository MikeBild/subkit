# UI-26 implementation design

## Components and boundaries

Reuse the connector template registry and documented discovery strategy for recorded AI contracts. `connectors/templates.ts:169` validates documented endpoints; `connectors/discovery/template-documented.ts:18` projects them into discovery results. Add optional request/response schemas and extraction guidance without changing existing endpoints. No new dependency is required.

Inputs reach discovery through `conversations/tools/discover-connector-endpoints.ts:65` (saved connector to template or base URL), then `connectors/discovery/index.ts:96` (template or URL match). Contracts are static evidence, never permission to execute a request. Preserve credential, egress, and write-confirmation guards in `conversations/tools/probe-connector.ts`.

Subsequent runtime work extends workflow types and the model step execution path with a named-connection web search adapter; reuse provider budget and trace accounting. Pure schema validation decides whether the empty value is legal before save. Provider transport is the test seam. Feed parsing uses the existing fast-xml-parser dependency. Dedupe uses tenant/workflow-scoped durable state with atomic reservation and successful-send commit, not mailbox reads.

## Pure functions and tests

- Documented endpoint to discovered endpoint: preserve request schema, response schemas and text extraction instructions. AC-2 tests exercise discovery with actual built-in templates, both explicit template and URL matching, with transport disabled; existing weather discovery remains unchanged.
- Search result validation: schema + provider result to validated payload or declared empty value and warning. AC-1 tests cover both provider wire shapes, invalid JSON, schema mismatch, timeout, rate limit, missing capability, save rejection, token and tenant budget limits.
- Feed text to normalized items. AC-4 tests cover RSS, Atom, namespaces, entities, invalid dates and request response-format integration.
- Scrape evidence to hard block or yellow finding. AC-5 tests cover oversized sitemap measurement, robots disallow and egress denial; final-card acknowledgment must precede first execution and emit an audit record.
- Latest goal/spec plus empty-result policy to judge input. AC-6 tests replace an intermediate goal, then preview empty watcher output without extraction warnings.
- Stable normalized key and TTL to notification eligibility. AC-7 database tests cover restart, concurrent runs, expiry and failed sends without committed keys.
- Connector candidates and authoring environment to selection. AC-8 tests cover one prod, multiple prod and explicit dev, including summary disclosure.
- AC-3 tests use a successful active same-tenant workflow fixture and exclude other tenants, failed runs and inactive workflows.
- AC-9 authoring journeys use synthetic providers and mail delivery, verify both specified schedules and filters within three turns, and normalized URL dedupe across sources.

## Parts

1. Recorded contract foundation (AC-2): templates, documented discovery projection and product tests. This part makes contracts discoverable without provider documentation requests; direct probe integration remains in part 2.
2. Recorded contract probe integration (AC-2 completion): `probe_connector` offers explicit `response_mode:contract` backed by the saved base URL and existing recorded template data. It requires connector access, consumes the existing rate token and audits access; it makes no provider request, needs no provider credential and reports `live_verified:false`. Existing live probe modes and confirmation policy stay unchanged. Product integration tests cover both providers, missing contracts, tenant isolation, audit and rate cap.
3. Authoring evidence (AC-3): enrich existing prior-workflow prompt references with current-version successful saved-run evidence, request body shape (never literal values), method/path and data selector. Query execution evidence within the tenant, excluding held-write previews. Reuse existing ranking and context budget. Product database tests exercise context assembly and exclude failed runs, stale versions and other tenants. Web search runtime (AC-1) remains the next slice before part 4: workflow validation/runtime, provider adapters, connection capabilities and budgets.
4. Feed and watcher preview handling (AC-4, AC-6): parser, request integration, latest-goal and empty-result policy tests.
5. Scrape confirmation and connector selection (AC-5, AC-8): final-card integration, audit and browser evidence at both widths, selection tests.
6. Durable notify-once and recipe (AC-7, AC-9): state migration, execution orchestration, recipe and full authoring journeys with local PostgreSQL/object storage; repository CI for DB checks as requested.

## Decisions

Keep approved specifications and index rows unchanged per owner instruction. No ad hoc search chat tool. No separate yellow confirmation. Do not send billable POST requests merely to discover a recorded contract. Do not infer success or schema evidence from failed workflows. Each part finishes with product tests and factory checks; unfinished criteria remain explicitly pending.

Evidence input: `llm/runtime/context-assembler.ts:343` calls `loadPriorWorkflows`, which calls `findSimilarActive`; `context-assembler/formatters.ts:531` renders each reference. `executions.workflow_version_id` links a successful saved execution to the exact definition. A successful old version must never validate an unexecuted replacement. Existing topology references without success remain pattern references only.

## Continuation sequencing: feed slice

Deliver the independent AC-4 slice before the remaining AC-1 runtime work, so it can ship with a complete consumer path. The current model runtime also participates in authority review and budgets; that larger integration stays pending rather than introducing a partially executable search kind. AC-6 remains pending after this feed slice.

Feed parsing reuses the bounded XML parser in `sandboxes/quickjs/stdlib/tools/xml.ts`, including declaration denial and structural limits. Expose a lazy `sk.feed.parse` helper through the existing helper generator and sandbox runtime. Normalize RSS channel items and Atom entries, preserving text and IDs, using the link when an ID is absent and null for invalid dates. HTTP request response-format integration will consume the same parser before selectors. Product tests execute the real QuickJS runtime with RSS/Atom fixtures and exercise the request path; no provider or mailbox is required.

Feed slice completed: `HttpRequestStepSchema` retains the format; `attemptParams` requests text through the existing guarded/capped transport; both `runHttpSinglePage` and `runHttpPages` normalize successful responses before response filters. HTTP errors retain their existing handling. Generated OpenAPI and lazy sandbox bundles carry the new surface. Remaining sequence: AC-1 runtime, AC-6 preview, AC-5/8 confirmation/selection, AC-7/9 dedupe/recipe. Parts 1–3 remain complete as reported; this slice completes AC-4 only.

## Continuation: connector selection slice (AC-8)

Deliver AC-8 independently before the larger web-search runtime integration. `runAuthoringPipeline` calls `resolveConnectors` before preflight and generation; choose the unique prod candidate for duplicate slug references there. Keep explicit UUID references and non-prod authoring unchanged. Use the task-run environment when present, otherwise prefer prod for unqualified slug authoring. Documentation-only resolution keeps its current behavior. Return selection disclosures through the authoring result and tool summary. Test real tenant-scoped database resolution (duplicates, deleted/foreign rows, explicit IDs, dev context; the database uniqueness constraint excludes multiple live prod rows) and pipeline preflight/context/result propagation. No execution authorization changes. AC-1, AC-5, AC-6, AC-7 and AC-9 remain pending.

Selection slice complete: database and pipeline tests verify preflight, generation input and disclosure. Remaining next slice is AC-1 runtime (providers, named connections, save validation, budgets and trace counts), then AC-6, AC-5 and AC-7/9. This part does not claim end-to-end live-model watcher journeys.

## Continuation: preview policy (AC-6)

The preview consumer (`tools/dry-run-workflow/judge.ts`) already resolves the current requirement and current spec, but the gate memo omits that resolved goal. Include the goal in the memo identity and test clarification without changing the definition. Add optional `empty_result_ok` to workflow definitions, carry it into execution context and suppress only empty-array extraction warnings. Retain null, missing-value and dropped-field diagnostics. Authoring recognizes explicit watcher/conditional-notification goals, while preserving explicit policy choices. Pass the policy to the judge as an exception for empty match lists, without skipping checks for other defects. Tests cover schema retention, actual sandbox execution and preview provider inputs. AC-1 and AC-5/7/9 remain separate runtime/confirmation/state work.

Preview slice implemented: schema/generated contracts retain the policy, draft reconciliation infers it after synchronizing the latest goal/spec (explicit false remains authoritative), execution carries it to transforms, and the judge receives the policy without bypassing other acceptance criteria. The memo now includes the resolved current goal and spec; unchanged previews still reuse verdicts. Product tests cover automatic generation, normalization, sandbox behavior and full dry-run wiring. Provider adherence to the revised judge instruction is not a live-model evaluation. Remaining work: AC-1 web-search runtime with named connections/authority/budgets, AC-5 audited final-card acknowledgment, then AC-7 durable dedupe and AC-9 complete recipes. These require additional coherent build runs; the original six-part estimate was too small.

## Continuation: yellow preflight acknowledgment (AC-5)

Persist probe uncertainties on the conversation draft session. The existing final-run card includes those findings in its summary and input, so it remains the only confirmation. Review finalization compares the displayed findings to the current draft and refuses automatic rule approval when findings remain; successful explicit approval records them in the existing transactional review audit. Existing whole-draft receipt fingerprints prevent stale acknowledgment. Keep transport limits, robots disallow and egress refusal intact. Product tests cover unavailable probes, oversized sitemaps, final-card display and review refusal/audit behavior. Current main is integrated without rewriting published branch history; new migrations must be 0061 or later.

The acknowledgment slice also carries findings in review receipts for linked review surfaces. Save-only remains available; turning on or running requires the findings on the current card and an explicit human decision. Automatic workspace rules cannot acknowledge them. Oversized responses preserve the existing byte cap and cancellation, and expose declared versus observed bytes. The legacy red_sitemap_threshold key remains compatible but now selects stronger scope advice, with its descriptions updated. Remaining next parts: AC-1 named-connection web search with save validation and budgets; then AC-7 durable successful-send dedupe and AC-9 the recipe and both complete authoring journeys. No new migration is needed for AC-5.

## Continuation: web search provider contract (AC-1, first slice)

`execution/core/web-search.ts` is the pure core the `web_search` step will call. It derives the declared empty value (`[]` for an array schema, `null` otherwise) and refuses an `output_schema` that does not admit it, with a message naming the empty value. It builds the OpenAI Responses request (`tools:[{type:"web_search"}]`, domain filter) and the Anthropic Messages request (server tool `web_search_20250305`, `allowed_domains`, `max_uses`). It reads output text, URL citations, search count and tokens from both response shapes, and settles a transport outcome: valid JSON (fenced or plain) limited to `max_results`, otherwise the empty value with a stable warning code for invalid JSON, schema mismatch, timeout or rate limit. Citations are deduplicated on a normalized URL (lowercase host, no fragment, no tracking parameters, no trailing slash), which `notify_once` reuses for keys. The step kind itself is not added yet: adding it to `StepSchema` without runtime dispatch would let a workflow save a step that cannot run.

Next slices: (a) `WebSearchStepSchema` in the step union, save validation through `checkWebSearchSchemaAdmission`, named AI connection resolution with capability check and the missing-capability authoring message; (b) runtime dispatch through the connector transport with the existing run token budget and tenant AI budget, the search count in the run trace; (c) AC-7 `notify_once` state (migration 0061 or later) with reservation and commit after a successful send; (d) AC-9 recipe and J1/J2 journeys.

## Continuation: web_search step wiring (AC-1, second slice)

`WebSearchStepSchema` (`kind: "web_search"`, `query`, `instructions`, `output_schema`, `connection`, optional `model`, `max_results` ≤ 50, `allowed_domains`) joins the step union and the domain types. Save validation (`workflows/core/web-search-step-checks.ts`) owns the declared empty value and refuses an `output_schema` that does not admit it, plus credential, secret and connector placeholders in `query` or `instructions` (same rule as model steps, because both go to the provider). The validator injects the JSON Schema contract so `workflows` keeps its subsystem boundary.

Runtime (`execution/steps/web-search.ts`) is an imperative shell around the pure core with injected dependencies (connection lookup, send, workspace AI budget, usage record), so tests need no provider. Order: placeholder refusal, placeholder resolution (query as plain text, instructions framed as untrusted data), named connection lookup in the run's tenant by id or case-insensitive name, capability check (OpenAI or Anthropic only; anything else fails with a named gap, never a silent fallback), run token cap (`checkPreCall`), workspace AI budget (`checkAndDecrement`, refusal recorded as `quota_exhausted`), send through the existing guarded AI connection transport (`aiConnectionEndpoint` + `fetchAiConnection`: connection policy, gateway headers, egress guard), then account tokens on the run budget and record usage. HTTP 429, 408/504 and the step timeout settle to the empty value with a `web_search_empty_result` warning; other provider errors fail the step. Output: `{ data, citations, searches }`, so the run trace shows the number of searches.

Authority: a web_search step is declared as a model call in the effect manifest (`webSearchCallOf`), with the data paths it sends, so the existing approval boundary and run admission cover it exactly like a model step. A spend-limit refusal fails the step rather than parking the run (parking stays limited to model steps).

Remaining: authoring guidance and the missing-capability offer in chat (UI-11) belong to the AC-9 recipe slice; AC-7 `notify_once` (migration 0061 or later); AC-9 recipe and J1/J2.

## Continuation: notify_once (AC-7)

Step kind `notify_once` (`items_from`, optional `key`, `ttl_days` 1–3650 with default 180, `commit_after`). It sits between the filter/score step and the send step. It reads the list at `items_from`, keys each item by `key` (a dot path) or else by `id`, `url` or `link`, normalizes URL keys with the web_search URL normalization, drops repeats inside the list and items sent within the TTL, and outputs `{ items, new_count, already_sent, unkeyed }`. Items without a key are left out with a `notify_once_unkeyed` warning, because they cannot be recognized on the next run.

Storage: no migration. The ledger lives in the existing encrypted, tenant-scoped `workflow_run_state` table under the reserved key `$notify_once:<step id>`, so tenant erasure, workflow deletion cascade and RLS already cover it. Keys are stored as SHA-256 hashes with their send time, never as URLs. The validator reserves the `$notify_once:` prefix for `state_read`/`state_write`.

Commit: the step registers its fresh keys in the run scope (`$notify_once`) under `commit_after`. The step runner records them only after that step succeeds, is not held, and the run does not hold writes, through `updateWorkflowState`, which serializes concurrent commits of one key with a transaction-scoped advisory lock and merges into the current ledger (expired keys are pruned, newest 5,000 kept). A failed or held send records nothing, so the next run sends the items again. A failing commit after a successful send keeps the step succeeded and adds a `notify_once_commit_failed` warning (the next run may repeat those items; the mail is never lost). Each commit is audited as `state.write` with the send step, the notify_once step and the number of keys.

Save validation: `items_from` names an earlier step; `commit_after` names a later step that is not notify_once and does not use `for_each` (one send for all new items, so success is unambiguous); notify_once itself does not loop. Sensitive runs refuse notify_once like other workflow-state steps.

Assumption: two runs of one watcher that overlap can both send the same new item, because keys are recorded after the send, as the spec requires; the lock only prevents lost ledger updates. Pending commits live in the run scope, so a run that resumes after a process restart between notify_once and its send records nothing and the next run repeats the items (never drops them).

Remaining: AC-9 recipe "Web watcher → email", authoring guidance for `web_search`/feed/`notify_once` and the missing-capability offer (UI-11), and the J1/J2 journeys.

## Continuation: Web watcher → email recipe (AC-9, first slice)

The recipe is a built-in solution (`connectors/solutions.json`, slug `web-watcher-to-email`), so the existing solution pack, `start_workflow_from_recipe` and the context assembler's recipe ranking (`intent_keywords`) offer it without a new surface. Shape: schedule trigger → `settings` transform (query, score threshold, recipient, sender, subject) → `web_search` (array `output_schema` that admits `[]`, connection `openai`) → `score` transform (threshold, URL dedupe) → `notify_once` (`items_from: score.data`, `key: url`, 180 days, `commit_after: send_mail`) → `branch` on `new_count > 0` → `build_mail` (`sk.buildMimeMessage`, escaped HTML) → Gmail `send_mail` → `result`. The workflow sets `empty_result_ok: true` and `max_llm_tokens_per_run`. Only a Gmail connector is required; the AI connection is named, not a connector placeholder. J1 and J2 are this recipe with their own cron, query and threshold; product tests validate both variants the way saving does.

Authoring guidance: the `workflow-step-kinds` skill named only 7 of the 10 step kinds. It now lists `model`, `web_search` and `notify_once`, describes the recipe shape (including feeds through `response_format: "feed"`) and the missing-capability rule. A test keeps the list complete: its kind list is typed as `Record<StepDef["kind"], true>`, so a new step kind fails typecheck until the test and the skill name it.

Missing capability (UI-11 edge case): `conversations/core/web-search-capability.ts` is a pure check over the definition and the workspace's AI connections (id, name, kind). A `web_search` step whose connection is missing or is neither OpenAI nor Anthropic yields a gap with a message and an offer (use the existing capable connection by name, or connect one under Settings › AI). `author_workflow` returns them as `web_search_gaps`; the skill tells the agent to relay them. No silent fallback; saving and the runtime refusal stay unchanged.

Remaining for AC-9: the J1/J2 journeys under `qa/` (goal to a saved, scheduled workflow in at most 3 user turns), which need the journey runner and a model.
