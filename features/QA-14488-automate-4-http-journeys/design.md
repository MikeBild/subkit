# QA-14488 design

All changes stay under `qa/` (plus this design note), as the approved scope requires.
One launcher suite `launcher-qa14488-http-catalog` in `qa/journeys/catalog.json`, harness in
`qa/http-catalog/qa14488/`, following the QA-14483 launcher pattern.

- `local.sh`: the QA-14483 launcher shell. It reuses the QA-14473 PostgreSQL and
  object-storage readiness probes (exit 77 and a blocked receipt per selected journey); the
  signed release pin, isolation and teardown stay with `qa/lib/launcher.sh`;
  `qa/mcp/qa5/verify.py` checks every claimed HTTP call against the Engine request log.
- `journey.mjs`: bootstraps a server-mode Engine and creates three separate people: the
  bootstrap owner, who writes every fixture through a key of their own (`writer`), a separately
  invited administrator (`admin`, the branding readback) and a separately invited member
  (`reader`, the category readback). Keys are redacted from receipts.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports (`call` for a JSON
  request as a named principal that answers `{status, body}`, `asset` for a binary read that
  answers `{status, type, sha256, png}`) and records observations; `judge(index, actual)` is the
  pure verdict. Every judged readback runs as the independent principal, never as the writer.
  `png(width, height)` builds a solid-colour PNG in-process (no ImageMagick dependency).

Expectations come from the catalog criteria, `cockpit-branding.en.md` (PNG up to 2 MiB and
4 megapixels, revisions, logo reads bound to a revision) and the OpenAPI contract of
`GET /v1/categories`, `POST /v1/categories/{name}/rename` and `/v1/intake/items`:

1. Pixel limit: the writer saves a 2000 x 2000 PNG (4,000,000 px, HTTP 200); the admin reader sees
   a new revision with the saved subtitle and a light logo. A 2001 x 2000 PNG (4,002,000 px) is
   refused with HTTP 400 `branding_image_invalid`; the admin reader then sees the same revision,
   subtitle and the same logo bytes (SHA-256) at that revision.
2. Intake counters: two inbox items in one category; the reader sees `intake_open`
   `{collected: 2, reviewing: 0}` and total 2. After the writer moves one into `reviewing` the
   reader sees `{collected: 1, reviewing: 1}`, the same total and two intake objects; reopening each
   item shows `reviewing` and `collected`.
3. Alias normalization: the writer saves aliases `"  \uff32oute  "` (fullwidth R, padded), `route`,
   `N\u00f6rd` (composed), `No\u0308rd` (decomposed) and `express`. The reader must see exactly three aliases, one per
   equivalence class (NFKC, trimmed, case-folded): route, n\u00f6rd, express. Which spelling of a class
   is kept is not judged. The member stays in the category.
4. Last member: after a successful purpose update (read back), the writer moves the only inbox
   item to another category, then submits an edit of the old category with the post-update
   revision. Expected 409 `conflict`; the reader sees the item in the new category (total 1) and
   no old category in `GET /v1/categories`.

Unexpected errors fail; an unreachable Engine or timeouts block.

Tests: in-memory ports with one fault per documented behaviour plus catalog registration and
individual selection (`qa/runner/qa14488.test.mjs`), and the blocked prerequisite guards of
`local.sh` (`qa/runner/qa14488-prerequisites.test.ts`). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` with the job's PostgreSQL and S3.
