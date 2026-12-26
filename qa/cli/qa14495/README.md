# QA-14495 cli journey

Launcher suite `launcher-qa14495-cli` (`qa/journeys/catalog.json`):

- `cli-share-existing-file-with-second-owner`

```sh
bun qa/runner/cli.ts run --target main --only cli-share-existing-file-with-second-owner
```

`local.sh` is the QA-14492 launcher shell: it starts a server-mode Engine from the release pin
through `qa/lib/launcher.sh` and prepares the signed Linux CLI of the subject
(`qa_launcher_prepare_cli`, version and digest checked). Without Docker it needs
`QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback `DATABASE_URL`) and
`QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service writes a blocked receipt per
selected journey and exits 77.

`journey.mjs` bootstraps the workspace. The owner acts through the signed CLI with a key of their
own; the CLI talks to a loopback proxy that forwards to the Engine and claims every CLI request in
`attempt.json`. A separately invited administrator is the independent HTTP reader. Setup (bootstrap,
the reader's invitation, the Egress settings) happens before `started`, so the Engine-log check
(`qa/mcp/qa5/verify.py`) covers the judged case only. One-time key values and invitation tokens are
withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`):

1. The owner creates two real `http` connectors. `files upload <binary> --link-to connector:<first>
   --json` stores a binary document; the reader sees it under the first owner only. `files link
   <fid> --to connector:<second>` links the existing file to the second owner. Over HTTP the reader
   must then find the same file ID under both owners (`GET /v1/files?linked_to=…`), exactly one new
   object in the tenant inventory, and the original size and SHA-256 in the metadata and in the
   downloaded content (`GET /v1/files/<fid>/content`). The link must send no other write request.
