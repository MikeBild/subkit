# Signed Slack chat integration journeys

Run on managed Linux with Docker Compose, OpenSSL, Python, Node, Playwright and Chromium:

```sh
QA_PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
  bash qa/exploratory/slack-chat/run.sh /path/to/empty-output v12.1.6
```

The launcher resolves the release, verifies the signed checksum manifest, and checks the Engine and Compose asset hashes. It mounts the unmodified signed Linux Engine binary in an isolated project. Set `QA_CHAT_RELEASE_CACHE` to reuse the four release assets locally with the same verification. Chromium accesses Cockpit through a localhost relay. The Engine is connected only to an internal network, where the official outbound Slack hostname resolves to the owned fixture with certificate validation enabled. External proxy variables are disabled for internal services. The fixture supplies a deterministic model and records only allowlisted request fields, bearer-match booleans, and synthetic messages. It never forwards to a provider.

The owner installs the workspace using the released chat API, creates a disposable member, and links that member's Slack account. The harness submits normal Slack Events API mentions with the fixture app's signature and sends an interaction using the actual delivered Approve button. It records the signed submissions' acknowledgments, fresh receiver thread state, independently reopened conversation payloads, and real Cockpit screenshots. The checkpoint is a conversation confirmation and has no external write side effect. Provider/model fixtures establish only the exercised behavior of the signed product.

Tagged contract: [External Chat reference](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/knowledge/seeds/external-chat.md) and [External Chat integration skill](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/skills/seeds/external-chat-integration.md).

Two more cases run with `chat-typed-approval.mjs` in the Cockpit chat:

- `chat-draft-save-contract` checks that a completed draft is saved automatically as an inactive version, with no draft-save card waiting for a click. This follows the approval model of 2026-12-07: everything before the final run happens without asking.
- `chat-typed-approval` checks that a typed “yes” confirms the one open final-run card like a click: the prepared workflow is turned on in production, runs exactly once, the grant records `approval_source: typed` and the card says “Confirmed by your reply in the chat.” Its report carries the id `chat-first-15-typed-yes-confirms-the-single-final-run-card` and needs release v14.11.0 or later.
