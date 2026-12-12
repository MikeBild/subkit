# UI-26: Web research and watcher workflows work out of the box

## Context
On 2026-12-06 two watcher workflows were authored in chat: a Tesla 0 % financing check and a used Hymer ML-T listing watch. Both needed many authoring rounds and hand-supplied contracts before they could be built. These were the blockers:
1. Authoring found no endpoint contract for the existing `openai` connector, which has no docs and fails discovery with 421. The active workflow `finans-advisor-chat` already calls `POST /v1/responses` successfully with that connector, but authoring did not use it as evidence. A live `web_search` call worked on the first try.
2. There is no built-in way to search the web from a workflow, so dealer listings on sites without an API could not be reached.
3. RSS/Atom feeds have to be parsed with hand-written regex in transforms.
4. `analyze_scrape_target` returns `red` whenever robots.txt or the sitemap cannot be *verified*, for example on a timeout or when the sitemap is too large. That is a hard block even when robots.txt does not disallow the path.
5. The preview judge and the `transform_empty_extraction` warning treat an empty match list as a defect, even for watchers whose normal result is "nothing new today". The judge also kept judging against an outdated intermediate goal ("output the raw body").
6. Dedupe against already-sent mail had to be built by hand. The first version used `messages.list`, which never returns content, so the dedupe never matched anything.
7. When two connectors share a slug (`google-gmail` prod and dev), authoring stops and asks, although only one of them is in prod.

## User stories
- As a workflow author, I describe a goal like "daily, search the web for X and email me new hits", and SubKit builds a working workflow without me supplying API contracts.
- As a workflow author, I get a dedicated step for web search and LLM extraction that is bound to a named AI connection and returns structured JSON.
- As a workflow author, feeds and "notify only on new items" work without custom code.

## Acceptance criteria
- AC-1: A new step kind `web_search` with the inputs `query`, `instructions`, `output_schema` (JSON Schema), `connection` (named AI connection, see UI-10), `max_results` and `allowed_domains`. Its output is JSON validated against `output_schema` plus the `citations[]`. With OpenAI it uses the Responses API `tools:[{type:"web_search"}]`, and with Anthropic the server web search tool. If parsing or validation fails, or the provider times out or rate-limits, the step returns the declared empty value with a warning and does not fail the run. The empty value is `[]` for an array schema and `null` otherwise; saving a workflow is refused with a clear message when its `output_schema` does not admit that empty value (for example `minItems: 1`).
- AC-2: The connector templates `openai` and `anthropic` ship a recorded contract for their message/response endpoints: request and response shape, and how to extract the output text. Authoring and `probe_connector` use it. An existing connector without docs gets the template's contract when its base_url matches.
- AC-3: Authoring treats active, successful workflows of the same tenant as evidence for a connector's endpoint contract (path, method, body shape, response projection). It cites them instead of asking the user.
- AC-4: A step kind or stdlib helper `sk.feed.parse(text)` parses RSS 2.0 and Atom into `[{title, link, published_at, summary, id}]`. Items without a valid date get `published_at: null`. A request step can declare `response_format: "feed"`.
- AC-5: `analyze_scrape_target` distinguishes "disallowed" (red, block) from "could not verify" (yellow). Yellow lets authoring continue and prepare the draft; the yellow finding is shown on the existing final-run confirmation card (UI-24) and must be acknowledged there before the first run. The acknowledgement is recorded in the audit log. There is no separate preflight question. Robots disallow and egress blocks stay hard blocks. Large sitemaps return yellow with the measured size, not red.
- AC-6: A workflow can declare `empty_result_ok: true`, which is set automatically for goals like "notify only when …" or "watch". With it, an empty match list does not trigger `transform_empty_extraction` or a judge failure. The preview judge always judges against the latest goal and spec, never an earlier intermediate goal (extends UI-8).
- AC-7: A built-in dedupe primitive `notify_once` keys on stable IDs and has a TTL, for example 180 days. It is stored in SubKit state, so reading the Gmail Sent folder is not needed. A run only sends items whose keys were not sent within the TTL, and it records the keys only after the send succeeds.
- AC-8: When several connectors share a slug and exactly one of them is `environment: prod`, prod authoring picks it without asking and says so in the summary.
- AC-9: A recipe "Web watcher → email" combines `web_search` or feed, filter/score transform, `notify_once` and the Gmail send. With it, the two journeys below go from goal to a saved, scheduled workflow in at most 3 user turns and with no hand-written contracts:
  1. J1: "Daily at 09:00: Does Tesla Germany offer 0% financing on a new Model Y? If so, email me at watcher@example.com."
  2. J2: "Daily at 08:00: Find newly listed used Hymer ML-T 570/580 vehicles at dealers within 150 km of Berlin, with a score of at least 90, and email me the links."

## Edge cases
- The AI connection is missing or lacks the web search capability: authoring names the gap and offers to connect a capable model (UI-11). It does not fall back silently.
- The web search returns a URL that already appears in a structured source: dedupe on the normalized URL.
- The provider rate-limits or times out: the step returns the declared empty value with a warning, and the next scheduled run tries again.
- Cost: `web_search` counts against `max_llm_tokens_per_run` and the tenant's AI budget, and shows the number of searches in the run trace.

## Out of scope
- Headless-browser scraping (Browserless) as a default path.
- Bypassing robots.txt disallow rules.
- Offering `web_search` as a chat tool for ad hoc research outside workflows.

## Decisions
- LLM web search is preferred over scraping dealer and marketplace sites.
- Dedupe state lives in SubKit, not in the mailbox.

## Open questions
- None.
