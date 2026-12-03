# Cockpit note consent and recurring rules

Run on managed Cloud Linux from the QA repository root. Install `npm ci --prefix qa` and use the system Chromium and Docker Compose.

```sh
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/chat-consent/run.sh .runtime/chat-consent
```

The runner verifies the release signature and executable checksums, starts a disposable engine with its own storage, and removes only its own resources. It configures a loopback-compatible fake model and a no-auth development HTTP connector to the synthetic notes receiver. The receiver keeps only synthetic notes and an independent journal. The model proposes an ordinary connector call once per new conversation. All decision actions must come from the signed-in Chromium member's buttons. The separate operator supplies the fixture configuration and provides a per-user settings control.

[Released consent guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/when-subkit-asks.en.md)

Pass `shift-updates` as the second argument to replay repeated personal approvals with the signed Cockpit. The controlled receiver logs the message ID and exact text of each write. The member approves two matching updates and inspects the rule scope before saving. The test compares the next exact-text update with a changed update, then uses a separate operation to test a rule learned from two different member-authored updates. It finishes with manual renewal through Settings and reads the expiry and member audit attribution independently.
