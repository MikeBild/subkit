# QA-14490 design

All changes stay under `qa/` (plus this design note), as the approved scope requires.
One launcher suite `launcher-qa14490-mcp` in `qa/journeys/catalog.json`, harness in
`qa/mcp/qa14490/`, following the QA-14487 launcher pattern.

- `local.sh`: the QA-14487 launcher shell. It reuses the QA-14473 PostgreSQL and
  object-storage readiness probes (exit 77 and a blocked receipt per selected journey); the
  signed release pin, isolation and teardown stay with `qa/lib/launcher.sh`;
  `qa/mcp/qa5/verify.py` checks the Engine request log.
- `journey.mjs`: bootstraps a server-mode Engine and creates four separate people: the
  fixture writer (owner), the MCP workspace member (`member` role, `*` + `mcp:authoring`), an
  independent HTTP member reader and, because the `member` role has no `audit:read`, an
  independent auditor (`admin` role) who reads the audit log. The MCP member and the HTTP reader
  are the two independent member identities the journeys name. Keys are redacted from receipts.
  A new workspace asks before a file leaves SubKit (Egress rule), so the owner allows workspace
  egress with `qa/lib/workspace-egress.mjs` as fixture setup; those requests are recorded so the
  Engine request-log check still accounts for every call.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports (`request` and
  `download` as a named principal, `resources` for the picker, `read` for `resources/read`; the
  MCP ports take `same` for the case's open session or `fresh` for a newly opened session of the
  same member) and records observations; `judge(index, actual)` is the pure verdict.

The HTTP API names a file `fid_<uuid>` while a picker URI may carry the bare UUID; the harness
matches a picker entry to the uploaded file by the UUID in either form and reads the URI the
picker advertises. The URI format is not judged.

Expectations come from the catalog criteria and the MCP resource contract (file picker entries
carry the file name as name and title, the stored media type and the size; the `File` template
advertises the generic `application/octet-stream`):

1. Byte count: the owner uploads a Markdown line with accented Latin and CJK characters
   (24 bytes, 18 characters). The picker
   entry in the open and in a freshly opened member session gives `size` 24, not 18; the member
   reader downloads exactly those 24 bytes over HTTP.
2. Media type: the owner uploads a CSV as `text/csv`. Both sessions' picker entries carry
   `mimeType` `text/csv` (not the template's generic type) and the file name as `name` and
   `title`; the member reader sees `text/csv` and the name over HTTP.
3. Client source: the member browses the picker in the open and in a fresh session; the auditor
   finds no `file.downloaded` entry for the file. The member then reads the advertised URI with
   `resources/read`, gets the uploaded text, and the auditor finds exactly one
   `file.downloaded` entry with `request_source` `mcp` and the member as actor.

Unexpected errors fail; an unreachable Engine or timeouts block.

Tests: in-memory ports with one fault per documented behaviour plus catalog registration and
individual selection (`qa/runner/qa14490.test.mjs`), and the blocked prerequisite guards of
`local.sh` (`qa/runner/qa14490-prerequisites.test.ts`). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` for each id with the job's PostgreSQL
and S3.
