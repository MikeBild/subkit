# QA-14507 cli journeys

Launcher suite `launcher-qa14507-cli` (`qa/journeys/catalog.json`):

- `intake-cli-default-selects-personal-category`
- `intake-cli-move-preserves-original-item`

```sh
bun qa/runner/cli.ts run --target main --only intake-cli-default-selects-personal-category
bun qa/runner/cli.ts run --target main --only intake-cli-move-preserves-original-item
```

`local.sh` is the QA-14506 launcher shell: it starts a server-mode Engine from the release pin through
`qa/lib/launcher.sh` and prepares the signed Linux CLI of the subject (`qa_launcher_prepare_cli`, version and
digest checked). The journeys start from two separate workspaces, so it also starts the comparison workspace: a
second Engine of the same signed binary on a sibling database (`comparison-database.mjs`, dropped at teardown), as
the QA-14481 launcher does. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a
loopback `DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service, or a server that
refuses the sibling database, writes a blocked receipt and exits 77. Each Engine's request log is checked against
the requests the journey made to it (`qa/mcp/qa5/verify.py`, `qa/lib/verify-log.py` for the comparison Engine).

`journey.mjs` bootstraps both workspaces. In each one the owner gets a key of their own and is the independent HTTP
reader; two invited members (`collector` and `peer`, role member) act over HTTP and through the signed CLI, each
with their own key and CLI home. The CLI talks to a loopback proxy per Engine that claims every CLI request in the
receipt. One-time key values and invitation tokens are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`). Each journey
runs once in each workspace with the same category names; every expectation must hold in both, and no item of one
workspace may appear in a read of the other. Expectations come from `use-subkit-from-a-coding-agent.en.md`
("Review collected material in the terminal").

1. **Personal default.** The collector's starting default (read over HTTP) gets an item of its own, so a list that
   ignored the change would show it. The collector collects an item in `release-research`, the peer one in
   `release-operations`. The peer runs `intake default --category release-operations --json`, then the collector
   `intake default --category release-research --json`. Each member's `intake list --json` without a category must
   name their own default and hold exactly their own item. Over HTTP, each member's `GET
   /v1/intake/default-category` must answer their own default, and the owner's reads of both categories
   (`state=collected`) must hold exactly the expected item.
2. **Move.** The collector and the peer each collect one item in `untriaged-project`; the owner reads both over
   HTTP. The collector runs `intake move --item <id> --category reviewed-project --json`. From other sessions the
   peer's signed CLI lists both categories and the owner reads both items and both categories over HTTP. The moved
   item must keep its ID, title and original snapshot and be the only item in `reviewed-project`; the neighbouring
   item must be unchanged (ID, category, title, original, state, version) and the only item left in
   `untriaged-project`.
