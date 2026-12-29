# QA-14508 design

All work stays under `qa/` (plus this note). The four journeys have two different givens, so they run in two
launcher suites built on `qa/lib/launcher.sh` and the QA-14500/QA-14506 launcher shells:

| Suite | Harness | Engine | Journeys |
|---|---|---|---|
| `launcher-qa14508-http-release` | `qa/http-release/qa14508/` | server mode ("Managed Cloud isolated signed Engine and PostgreSQL") serving a verified CLI bundle under `/install` | `engine-cli-bundle-serves-verifiable-release-manifest`, `engine-agent-skill-installer-writes-verbatim-skill-in-selected-directory`, `engine-agent-skill-installer-includes-same-engine-reference-set` |
| `launcher-qa14508-http-notifications` | `qa/http-notifications/qa14508/` | local workspace ("Synthetic local workspace with two independent member identities") | `engine-http-channel-protects-destination-with-rule` |

The exploratory sources (`qa/exploratory/release-distribution-contract/journey.mjs`,
`qa/exploratory/engine-http-channel-policy/journey.mjs`) stay as they are; their checks are the starting point.

Each harness has the same three parts:

- `local.sh`: release pin, readiness of PostgreSQL (and object storage for the server-mode suite) with a blocked
  receipt and exit 77 when missing, Engine start, Engine-log check (`qa/mcp/qa5/verify.py`), teardown.
- `journey.mjs`: setup before `started`, the ports, `attempt.json`.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is the pure
  verdict.

Expectations come from the criteria and the documentation:

- OpenAPI `GET /install/skill`: installs `build-or-adopt` into `SUBKIT_SKILL_DIR` and "fetches this engine's
  decision-and-install pages next to it as references"; `GET /install/skill/SKILL.md`: "The skill the installer
  at /install/skill writes, served verbatim". The expected reference set is the `references/<page>` list the
  served skill file documents.
- OpenAPI `GET /install/SHA256SUMS` and `/install/SHA256SUMS.sig`: the release checksum manifest and its detached
  signature. "Independently downloaded release" is a separate download of the release's `SHA256SUMS` and
  `SHA256SUMS.sig` from the GitHub release URL (the runner's curl shim serves the main subject's assets there);
  the signature is verified with `QA_RELEASE_PUBLIC_KEY` (the main subject's one-time key or
  `qa/release-public-key.pem`).
- OpenAPI `DELETE /v1/notifications/channels/{id}`: `409` "Channel still targeted by notification rules".

Decisions:

- The skill installer fetches its script through a recording loopback proxy that keeps the proxy's `Host`, so
  the script's `ENGINE_URL` is the proxy and every `curl` of the installer is recorded and claimed for the
  Engine-log check. The independent reader reads the Engine directly with `fetch`.
- Each installer case runs in its own scratch override directory with its own scratch `HOME`; the default
  skill directories under that `HOME` must stay absent.
- The channel journey's operator and reader are two invited members with their own keys; the reader's lists
  are the readback.

## Tests

- `qa/runner/qa14508.test.mjs`: catalog registration and `--only` selection (AC-1..AC-5), English journey text,
  and `exercise` + `judge` against in-memory ports with one fault per part of each criterion.
- `qa/runner/qa14508-prerequisites.test.ts`: both `local.sh` without PostgreSQL (and the release suite without
  object storage) write a blocked receipt and exit 77 (edge case).

## Parts

One part.
