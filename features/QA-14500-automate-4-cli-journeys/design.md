# QA-14500 design

All journey work stays under `qa/` (plus this note and the German-text budget of `qa/journeys/catalog.json`
in `apps/engine/scripts/audit/allowlists/german-text.txt`, lowered by the repository rule for translated
journeys). One launcher suite `launcher-qa14500-cli` in `qa/journeys/catalog.json`, harness in
`qa/cli/qa14500/`, following the QA-14501 cli launcher (`qa/cli/qa14501/`). The exploratory sources the
catalog pointed at (`qa/exploratory/connectors/cases.mjs`, `qa/exploratory/release-distribution-contract/journey.mjs`,
`qa/exploratory/execution-origin/journey.mjs`) stay as they are; their checks are the starting point for the
expectations, run here against a server-mode Engine with the signed CLI and a separately invited reader.

- `local.sh`: the QA-14501 launcher shell. It prepares the signed CLI before the Engine starts and configures
  the Engine with a verified CLI bundle (signed `SHA256SUMS`, its signature, the verified Linux CLI), which the
  installer journey reads back. `qa/lib/launcher.sh` gets one optional pass-through, `QA_ENGINE_BINARIES_DIR`
  → `SUBKIT_BINARIES_DIR`, in the style of `QA_ENGINE_EXTRA_CA_CERTS`; every other launcher is unaffected.
- `journey.mjs`: bootstrap, owner key, the invited reader (HTTP and their own CLI key), the recording CLI
  proxy, anonymous reads of the installer routes, and the verified release side (`ports.verified`).
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is the
  pure verdict. Expectations per journey are listed in `qa/cli/qa14500/README.md`.

Expectations come from the criteria, `http-api.en.md` (start a run, `q=` searches name and slug), the OpenAPI
description of `/install` and the CLI help (`connectors patch`: "only the fields it names change";
`connectors create`: "--file runs validate and probe ... pass --skip-checks to bypass"; `workflows run
--draft`: "no commit").

## Tests

- `qa/runner/qa14500.test.mjs`: catalog registration and `--only` selection (AC-1..AC-5), English journey
  text, and `exercise` + `judge` against an in-memory Engine and CLI with one fault per part of each criterion.
- `qa/runner/qa14500-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a
  blocked receipt and exits 77 (edge case).

## Parts

One part.
