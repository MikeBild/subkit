# Queued mail recipient binding

Run on managed Cloud Linux from the QA root with Docker, system Chromium, Node, OpenSSL, jq and `npm ci --prefix qa`.

```sh
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/installed-cockpit-positive/run.sh .runtime/transactional-outbox \
  "$PWD/qa/exploratory/transactional-outbox/journey.mjs"
```

The signed runner creates and removes an isolated tenant and services. The one loopback fixture is a read-only HTTP queue with two different addresses and the same subject. A control workflow reads the first entry and composes MIME without a transport. The operator reviews a separate sensitive workflow with the released `gmail_outbox` profile and grants its reviewed execution authority through a Cockpit browser session. The stale MIME for entry one is then used while the queue returns entry two. The regression asserts that the released send step fails at the authority boundary and produces no attempted mail receipt. The runner's deny-all external proxy and lack of provider credentials keep the case local. Only synthetic addresses are used. This is a pre-dispatch test.

[Released queued-mail contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/transactional-email-replies.en.md#send-one-email-per-queued-message)
