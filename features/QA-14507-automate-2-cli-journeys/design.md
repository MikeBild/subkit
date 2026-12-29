# QA-14507 design

All work stays under `qa/` (plus this note and the German-text budget the repository rules ask to lower). One
launcher suite `launcher-qa14507-cli` in `qa/journeys/catalog.json`, harness in `qa/cli/qa14507/`, following the
QA-14506 cli launcher (`qa/cli/qa14506/`) and, for the second workspace, the QA-14481 launcher
(`qa/cli/qa14481/`, a second Engine of the same signed binary on a sibling database). The exploratory source the
catalog pointed at (`qa/exploratory/intake-cli-recovery/journey.mjs`) stays as it is; its checks are the starting
point.

- `local.sh`: the QA-14506 launcher shell (release pin, server-mode Engine, signed CLI, blocked receipts and exit
  77 without PostgreSQL or object storage, Engine-log check) plus a second server-mode Engine, the comparison
  workspace, on a sibling database (`comparison-database.mjs`), checked against its own Engine log. A server that
  refuses the sibling database blocks both journeys: their starting state needs two workspaces.
- `journey.mjs`: per workspace bootstrap, the owner's own key (the independent HTTP reader, never a CLI caller in
  the cases), two invited members (`collector`, `peer`, role `member`) with their own API keys, CLI homes and HTTP
  access; one recording CLI proxy per Engine. Ports: `cli(args, {on, as})`, `request`, `probe`.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports and runs each journey once in each
  workspace with the same category names; `judge(index, seen)` is the pure verdict.

Expectations come from the criteria and `use-subkit-from-a-coding-agent.en.md` ("Review collected material in the
terminal": `intake list` shows collected items in your default category, `intake default --category` changes your
personal default category, `intake move --item --category` moves an entry, `--json` is machine readable, these
actions preserve the item's original). HTTP read-backs use `GET /v1/intake/default-category` (each member's own
key: the default is personal), `GET /v1/intake/items?category=&state=collected` and `GET /v1/intake/items/{id}`.

1. **Personal default.** The collector's starting default is read over HTTP; an item is collected in that
   category too, so a list that ignores the change would show it. Collector and peer each collect one item in their
   future default category. The peer sets `release-operations`, then the collector sets `release-research` through
   the signed CLI. Each member's unfiltered `intake list --json` must name their own default and hold exactly
   their item; each member's HTTP default must match; the owner's HTTP reads of both categories hold exactly the
   expected item.
2. **Move.** The collector and the peer each collect one item in `untriaged-project`. The owner reads both over
   HTTP. The collector runs `intake move --item <id> --category reviewed-project --json`. From other sessions the
   peer's signed CLI lists both categories and the owner reads both items and both categories over HTTP: the moved
   item has the same ID, the target category, the same title and the same original snapshot; the neighbouring item
   is unchanged (ID, category, title, original, state, version) and is the only item left in the source category.

Both workspaces: every expectation holds in each one, and no item ID of one workspace appears in a read of the
other.

## Tests

- `qa/runner/qa14507.test.mjs`: catalog registration and `--only` selection (AC-1..AC-3), English journey text,
  and `exercise` + `judge` against an in-memory pair of Engines and CLIs with one fault per part of each criterion.
- `qa/runner/qa14507-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a blocked
  receipt and exits 77 (edge case).

## Parts

One part.
