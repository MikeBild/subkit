# QA-14487 design

All changes stay under `qa/` (plus this design note), as the approved scope requires.
One launcher suite `launcher-qa14487-mcp` in `qa/journeys/catalog.json`, harness in
`qa/mcp/qa14487/`, following the QA-14482 launcher pattern.

- `local.sh`: the QA-14482 launcher shell. It reuses the QA-14473 PostgreSQL and
  object-storage readiness probes (exit 77 and a blocked receipt per selected journey); the
  signed release pin, isolation and teardown stay with `qa/lib/launcher.sh`;
  `qa/mcp/qa5/verify.py` checks the Engine request log.
- `journey.mjs`: bootstraps a server-mode Engine and creates three separate people: the
  fixture writer (owner), the MCP workspace member (`member` role, `*` + `mcp:authoring`) and
  an independent HTTP member reader. These are the two independent member identities the
  journeys name. Keys are redacted from receipts.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports (`request` as a
  named principal, `mcp` tools, `resources` for the picker, `templates` for
  `resources/templates/list`, `read` for `resources/read`; the MCP ports take `same` for the
  case's open session or `fresh` for a newly opened session of the same member) and records
  observations; `judge(index, actual)` is the pure verdict. Every judged HTTP readback runs as
  the member reader, never as the fixture writer.

Expectations come from the catalog criteria and the MCP resource contract (picker entries are
`connector://<id>` with the display name as title and the saved summary as description; the
`Connector` template takes the connector id) and the `list_connectors` / `GET /v1/connectors`
`category` filter:

1. Category with summary: a connector without category is listed in the picker. After the
   writer saves category `regional-tools` and summary `Replenishment reports for Montréal.`, the
   open and a freshly opened member session list a description that names the category and
   still contains the summary verbatim (the label must not replace it); the reader sees the
   category and summary over HTTP. The exact label format is not judged, only that both parts
   are there.
2. Display name change: after a `PATCH name`, the open and a fresh session show the new title
   at the same `connector://<id>` URI, listed exactly once; the reader sees the new
   `display_name`.
3. Template: the member's `resources/templates/list` advertises `Connector` with an `{id}`
   placeholder; expanding it with a saved connector's id and reading it in the open and in a
   fresh session returns that URI, the advertised media type and the saved id; the reader
   sees the same id over HTTP.
4. Empty category: MCP `list_connectors` and the reader's `GET /v1/connectors?category=` for a
   category without connectors return no items and total 0; the populated control category
   returns exactly its connector on both channels. The journey's "confirmation metrics" wording
   has no criterion, so nothing is judged on it.

Unexpected errors fail; an unreachable Engine or timeouts block.

Tests: in-memory ports with one fault per documented behaviour plus catalog registration and
individual selection (`qa/runner/qa14487.test.mjs`), and the blocked prerequisite guards of
`local.sh` (`qa/runner/qa14487-prerequisites.test.ts`). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` for each id with the job's PostgreSQL
and S3.
