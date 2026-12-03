# First-run workspace and compatible provider switch

The signed Linux CLI reads the released engine's bootstrap banner and uses `subkit init` against a fresh workspace. Production loads runtime settings from PostgreSQL. The bootstrap CLI accepts a provider, model and API key, and has no compatible-endpoint flag. The regression uses its documented offline mock option to provision the owner, then configures two loopback OpenAI-compatible endpoints through the public runtime settings API. This exercises manual provider replacement with loopback fixtures. [First-run setup](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/first-run-setup.en.md) · [Production settings loader](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/config/loader.ts) · [Provider setting scopes](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/config/schema.ts)

The first case checks one-time provisioning and saved profile. The second signs in as the fresh owner, checks a persisted and visible completion from A, saves B, observes B reject A's credential, corrects it and checks a new completion from B with no additional A calls. The user-owned Cockpit API key follows the public identity API flow. Fixture values and CLI profile keys stay in the temporary runtime. [Known sign-in documentation issue #507](https://github.com/MikeBild/subkit/issues/507)

```bash
npm ci --prefix qa
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/first-run-provider/run.sh /tmp/first-run-provider-evidence
```

Use a new output directory with Chromium, Docker Compose, Node, Python and OpenSSL installed. `QA_FIRST_ENGINE_CACHE` and `QA_FIRST_CLI_CACHE` may provide local release files. Their bytes are checked against the signed manifest before use.

## Automatic fallback

Pass `fallback` as the second argument and use a fresh output directory. The variant uses an Anthropic-compatible primary and an OpenAI-compatible alternate, both on loopback. A regular member asks three stockroom questions in one conversation while the primary is healthy, returning HTTP 503, then healthy again. The test checks receiver receipts, persisted answers, member usage, and settings before and after. It uses the public settings API for setup and verifies the conversation again in a fresh Cockpit session.
