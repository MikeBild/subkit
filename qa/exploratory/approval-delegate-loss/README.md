# A saved approval delegate loses eligibility

Run on managed Cloud Linux with Docker, Node, system Chromium, OpenSSL, jq and the Playwright package from `npm ci --prefix qa`.

```sh
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/installed-cockpit-positive/run.sh .runtime/approval-delegate-loss \
  "$PWD/qa/exploratory/approval-delegate-loss/journey.mjs"
```

The signed runner provisions a disposable workspace and removes its resources. The requester is an administrator who configures their own Setup choice. A separate active Member is the delegate, and a second administrator changes that person's role to End user in People. A workflow and its schedule generate a real pending version approval. The replay compares the saved Setup warning, the original requester's and delegate's Overview attention rows, and the relevant action controls. Independent API reads verify the same approval and unchanged Setup save time. No approval is granted. The fixture schedule is paused during cleanup.

Outbound device notification delivery is outside the fixture. The HTTP `waiting_on` field and visible Overview state are the routing observations.

[Released notifications guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/notifications-and-quiet-hours.en.md#route-approval-notifications-to-another-person) · [Prior promotion control](../../notification-delegate/)
