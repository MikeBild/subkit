# QA-14508 release distribution http journeys

Launcher suite `launcher-qa14508-http-release` (`qa/journeys/catalog.json`):

- `engine-agent-skill-installer-includes-same-engine-reference-set`
- `engine-agent-skill-installer-writes-verbatim-skill-in-selected-directory`
- `engine-cli-bundle-serves-verifiable-release-manifest`

```sh
bun qa/runner/cli.ts run --target main --only engine-cli-bundle-serves-verifiable-release-manifest
bun qa/runner/cli.ts run --target main --only launcher-qa14508-http-release
```

`local.sh` is the QA-14500 launcher shell: PostgreSQL and object-storage readiness (a missing or unreachable
service writes a blocked receipt and exits 77), the release pin, teardown through `qa/lib/launcher.sh` and the
Engine-log check through `qa/mcp/qa5/verify.py`. Before the Engine starts it downloads the signed Linux CLI of
the subject, verifies the signature of the subject's `SHA256SUMS` and starts a server-mode Engine with a CLI
bundle made of that manifest, its signature and the verified CLI (`QA_ENGINE_BINARIES_DIR`, passed to the Engine
as `SUBKIT_BINARIES_DIR`).

`journey.mjs` completes the bootstrap before `started`, so the Engine-log check covers the judged cases only.
The release operator runs the Engine's skill installer: the script is fetched from `/install/skill` through a
recording loopback proxy that keeps its own `Host`, so the script's `ENGINE_URL` is the proxy and every `curl`
of the installer is claimed in `attempt.json`. Each installer run gets a fresh scratch override directory
(`SUBKIT_SKILL_DIR`), a fresh scratch `HOME` and `TMPDIR`. The independent reader reads the Engine directly.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`).

1. **Reference set.** The expected reference pages are the `references/<page>` entries the served skill file
   (`GET /install/skill/SKILL.md`) documents. After the installer exits 0, `build-or-adopt/references/` in the
   override directory must hold exactly those pages, each non-empty and byte-identical to a new direct
   `GET /llms/<page>`.
2. **Verbatim skill.** The installer must exit 0 and create only `build-or-adopt/` in the override directory;
   `build-or-adopt/SKILL.md` must be non-empty and byte-identical to `GET /install/skill/SKILL.md`
   (`text/markdown`). The default skill directories (`~/.claude/skills`, `~/.agents/skills`) under the scratch
   `HOME` must stay absent.
3. **Release manifest.** `GET /install/SHA256SUMS` and `GET /install/SHA256SUMS.sig` must answer 200 and equal
   a separate download of the release's `SHA256SUMS` and `SHA256SUMS.sig` from the GitHub release URL (the
   runner's curl shim serves the main subject's assets there), and the served manifest must verify against
   the served signature with `QA_RELEASE_PUBLIC_KEY` (default `qa/release-public-key.pem`). A failed separate
   download blocks the journey instead of failing it.
