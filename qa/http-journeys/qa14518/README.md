# QA-14518 http journeys

Launcher suite `launcher-qa14518-http` (`qa/journeys/catalog.json`):

- `finance-retains-decimal-cent-above-javascript-integer-range`
- `half-even-reconcile-mixed-statement`
- `http-async-reconnect-retrieve-two-terminal-dispatch-results`
- `http-file-batch-mixed-slot-map`

```sh
bun qa/runner/cli.ts run --target main --only finance-retains-decimal-cent-above-javascript-integer-range
bun qa/runner/cli.ts run --target main --only half-even-reconcile-mixed-statement
bun qa/runner/cli.ts run --target main --only http-async-reconnect-retrieve-two-terminal-dispatch-results
bun qa/runner/cli.ts run --target main --only http-file-batch-mixed-slot-map
bun qa/runner/cli.ts run --target main --only launcher-qa14518-http
```

- `local.sh` is the QA-14519 launcher shell: a missing or unreachable PostgreSQL or object store writes a blocked
  receipt and exits 77; then the release pin, a server-mode Engine, teardown (`qa/lib/launcher.sh`) and the
  Engine-log check (`qa/mcp/qa5/verify.py`).
- `journey.mjs` completes the setup before `started`: the bootstrap owner writes every fixture and approves in a
  browser session, an invited member (`reader`) reads files back, an invited administrator (`reviewer`) reads runs
  back.
- `client.mjs` is the asynchronous dispatch client of journey 3, started as two separate processes.
- `cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`).

1. **One cent beyond the safe integer range.** A draft run adds `0.01` to `9007199254740992` (2^53) and to `25` with
   `sk.money.add`. The start response and the step the reviewer reopens must hold `9007199254740992.01` and `25.01`.
2. **Half-even reconciliation.** One approved workflow rounds five ties separately and compares the total with two
   statements. The reviewer must see the approved version active and both stored runs under that approval: the total
   `24.44`, statement `24.44` `approved`, statement `24.43` `open_for_review` with variance `0.01`. Half-up would
   total `24.45`.
3. **Two asynchronous dispatches.** The first process sends two `"async": true` runs, stores the 202 receipts in a
   file and ends. The second process knows only that file: it polls the stored IDs until they are terminal, reads the
   results (7 and 13) and sends the first dispatch again with its idempotency key. The replay must answer the first
   ID with `idempotent_replay: true`, and both the client and the reviewer must then list exactly the two runs. The
   approval allows four runs, so a wrong third run would show up instead of being refused.
4. **A mixed batch.** `POST /v1/files/batch-create` with new, known and new bytes. The known position must return the
   existing file (`dedup: true`, no upload URL), each new position its own upload grant with the length of its bytes.
   The reader checks file name and state per position, and downloads every position's exact bytes after the uploads in
   a browser session (an API-key download waits for an Egress approval).
