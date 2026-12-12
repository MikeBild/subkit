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
3. Web search and authoring evidence (AC-1, AC-3): workflow validation/runtime, provider adapters, connection capabilities, budgets and successful-workflow evidence. Verify product unit/integration tests and repository checks.
4. Feed and watcher preview handling (AC-4, AC-6): parser, request integration, latest-goal and empty-result policy tests.
5. Scrape confirmation and connector selection (AC-5, AC-8): final-card integration, audit and browser evidence at both widths, selection tests.
6. Durable notify-once and recipe (AC-7, AC-9): state migration, execution orchestration, recipe and full authoring journeys with local PostgreSQL/object storage; repository CI for DB checks as requested.

## Decisions

Keep approved specifications and index rows unchanged per owner instruction. No ad hoc search chat tool. No separate yellow confirmation. Do not send billable POST requests merely to discover a recorded contract. Do not infer success or schema evidence from failed workflows. Each part finishes with product tests and factory checks; unfinished criteria remain explicitly pending.
