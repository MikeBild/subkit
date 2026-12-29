# QA-14509 installer and file category http journeys

Launcher suite `launcher-qa14509-http-installer-files` (`qa/journeys/catalog.json`):

- `engine-installer-powershell-retains-windows-binary-and-destination`
- `files-clear-category-removes-filter-match`

```sh
bun qa/runner/cli.ts run --target main --only engine-installer-powershell-retains-windows-binary-and-destination
bun qa/runner/cli.ts run --target main --only files-clear-category-removes-filter-match
bun qa/runner/cli.ts run --target main --only launcher-qa14509-http-installer-files
```

`local.sh` is the QA-14491 launcher shell: PostgreSQL and object-storage readiness (a missing or unreachable
service writes a blocked receipt and exits 77), the release pin, a server-mode Engine ("Managed Cloud isolated
signed Engine and PostgreSQL"), teardown through `qa/lib/launcher.sh` and the Engine-log check through
`qa/mcp/qa5/verify.py`.

`journey.mjs` completes the setup before `started`, so the Engine-log check covers the judged cases only: it
bootstraps the Engine, keeps the owner as the synthetic writer (with a key of their own), invites a separate
member as the independent reader and signs the reader in through the product's API-key login form for a browser
session.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`).

1. **Windows installer.** The release operator and the reader each read `GET /install.ps1` anonymously. Both
   reads must answer 200 with `text/plain` (OpenAPI), be a PowerShell script, select exactly the asset
   `subkit-windows-x64.exe`, default the destination to a `Programs\…` folder under `$env:LOCALAPPDATA` (the
   user's local programs folder, never `$env:ProgramFiles`) and be byte-identical. The version pin is recorded,
   not judged.
2. **Clearing a category.** The writer uploads a text file (`POST /v1/files/inline`), sets a named category and
   clears it in a second `PATCH /v1/files/{id}` with `category: null`. The reader must see the file under
   `GET /v1/files?category=<name>` before the clear and not after it, reopen the same id with the default
   category `other`, and download the original bytes from `GET /v1/files/{id}/content`. The download runs in the
   reader's browser session: an API-key download is an external request that the documented Egress guard holds
   for a person's approval (`409 approval_required`), independent of the category.
