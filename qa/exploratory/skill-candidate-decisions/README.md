# Skill candidate decisions

Replay on managed Cloud Linux with Chromium, Node, Docker Compose, Python, jq and OpenSSL. The runner needs a fresh output directory and uses the signed native Engine and release CLI. It provisions one disposable curator, a loopback OpenAI-compatible model fixture and two loopback MCP paths with disjoint inventory tools. The fake model supplies ordinary authoring tool calls in response to real Cockpit chat turns. The released Engine performs the handshakes, saves the connectors and creates the proposals. No database fixtures are inserted.

```sh
npm ci --prefix qa
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/skill-candidate-decisions/run.sh /tmp/skill-candidate-evidence
```

Optional `QA_FIRST_ENGINE_CACHE` and `QA_FIRST_CLI_CACHE` provide local release binaries. `QA_CANDIDATE_RELEASE_CACHE` can supply a previously resolved release receipt, signed manifest, and Compose artifact. The launcher verifies signatures and binary/Compose hashes on every replay. The temporary engine allows the explicit local test destinations through its supported egress setting and blocks other HTTP(S) proxy destinations. The closure removes its own projects and fixtures.

The curator reviews both candidates under Skills, accepts Cedar, and discards Birch. The acceptance should create exactly the named active skill visible in a fresh Cockpit session. Birch must remain rejected, absent from the installed inventory and excluded from open proposals. The released bulk controls apply one decision type to a selection, so this scenario uses separate decisions. [Released Skills guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md#decide-skill-proposals) · [Released MCP candidate source](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/conversations/persistence/connector-skill-candidate.ts)
