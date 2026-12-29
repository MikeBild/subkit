# QA-14515 file category search and statistics http journeys

Launcher suite `launcher-qa14515-http-files` (`qa/journeys/catalog.json`):

- `files-search-by-category-only`
- `files-stats-exclude-deleted-file`

```sh
bun qa/runner/cli.ts run --target main --only files-search-by-category-only
bun qa/runner/cli.ts run --target main --only files-stats-exclude-deleted-file
bun qa/runner/cli.ts run --target main --only launcher-qa14515-http-files
```

`local.sh` is the QA-14509 launcher shell: PostgreSQL and object-storage readiness (a missing or unreachable
service writes a blocked receipt and exits 77), the release pin, a server-mode Engine ("Managed Cloud isolated
signed Engine and PostgreSQL"), teardown through `qa/lib/launcher.sh` and the Engine-log check through
`qa/mcp/qa5/verify.py`.

`journey.mjs` completes the setup before `started`, so the Engine-log check covers the judged cases only: it
bootstraps the Engine, keeps the owner as the synthetic writer (with a key of their own) and invites a separate
member as the independent reader (with a key of their own).

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`). The writer
uploads each fixture (`POST /v1/files/inline`) and writes every change; every judged read is the reader's.

1. **A category-only search.** The writer uploads two files; a unique category term (`qa-cobalt-<random>`, the
   documented lowercase-dashed category format) is in neither filename nor either file's content. The reader's
   `GET /v1/files?q=<term>` must list nothing before `PATCH /v1/files/{id}` with `{category}` and exactly the
   classified file afterwards. The reader reads the new category on that file, and the sibling keeps its own.
2. **Statistics after a delete.** The writer uploads a file to delete and a sibling. Before and after
   `DELETE /v1/files/{id}` (204) the reader's `GET /v1/files/stats` and `GET /v1/files` must agree: the statistics
   total equals the number of listed files and the list's `total`, and the status counts and size buckets add up
   to the total. After the delete the statistics total and the deleted file's status count fall by exactly one,
   the list no longer holds the deleted ID, and the sibling is still listed and opens for the reader.
