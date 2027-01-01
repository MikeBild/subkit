# QA-14477 cli journeys

Launcher suite `launcher-qa14477-cli` (`qa/journeys/catalog.json`):

- `cli-force-retransmission-of-known-content`
- `cli-issue-least-privilege-key-once`
- `cli-knowledge-restore-bundle`

```sh
bun qa/runner/cli.ts run --target main --only cli-knowledge-restore-bundle
```

`local.sh` is the QA-14479 launcher shell plus the signed Linux CLI (`qa_launcher_prepare_cli`): it
starts a server-mode Engine from the release pin through `qa/lib/launcher.sh`. Without Docker it
needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback `DATABASE_URL`) and
`QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service writes a blocked receipt per
selected journey and exits 77.

`journey.mjs` bootstraps the workspace. The owner acts through the signed CLI with a key of their
own; the CLI talks to a loopback proxy that forwards to the Engine and claims every CLI request in
`attempt.json`. A separately invited administrator is the independent HTTP reader. Setup (bootstrap,
the reader's invitation and the workspace Egress rule that API-key file downloads need since #1436)
happens before `started`, so the Engine-log check (`qa/mcp/qa5/verify.py`) covers the judged cases
only. One-time key values and invitation tokens are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`):

1. A 6 MiB file (above the CLI's 5 MiB inline limit, so the sha256 dedup path applies) is delivered,
   uploaded again as the deduplicated control, then forced with `files upload --no-dedup`, once with
   `--json` and once as text. One active file per content is the rule (`files_tenant_sha256_uq`), so
   each forced upload must send its bytes once, answer the existing file ID and say that the content
   already existed (`"dedup": true`, "already existed"). The reader finds the record unchanged, ready
   and downloadable with the delivered SHA-256, no temporary upload and exactly one file with that
   content.
2. `apikeys create --name … --scopes workflow:read`; the reader's key inventory and `apikeys list`
   show the named key with only `workflow:read` and without its value; with the key, a separate HTTP
   caller reads the workflow list and detail (200) and is refused the rename (403); the workflow
   stays unchanged until the administrator's own rename persists.
3. `knowledge-sources import` of a bundle with `topic.md`, a reimport of the changed topic on the same
   slug and `knowledge-sources restore --to 1`; the reader finds one source for the slug, history
   3, 2, 1 with only version 3 current, version 3's content hash equal to version 1's, and the stored
   `topic.md` of versions 1 and 3 hashing to the original file.
