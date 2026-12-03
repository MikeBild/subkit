# Real overnight notification boundary

Use managed Cloud Linux during the Kathmandu early-morning interval, with Chromium, Node, Docker Compose, Python, jq and OpenSSL. The browser uses Europe/Berlin and the test account chooses the released browser's `Asia/Katmandu` timezone identifier. The regression picks a cutoff roughly two real minutes ahead, chooses only the previous local weekday and sets the start to 22:00. It samples the actual Cockpit indicator before and after the cutoff without moving the system clock. A real pending synthetic approval remains actionable through the transition.

```sh
npm ci --prefix qa
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/overnight-notifications/run.sh /tmp/overnight-notification-evidence
```

The runner signs in an ordinary synthetic member and uses the offline mock provider. Optional `QA_CANDIDATE_RELEASE_CACHE`, `QA_FIRST_ENGINE_CACHE`, and `QA_FIRST_CLI_CACHE` supply previously downloaded release metadata and binaries. The runner verifies the detached signature and checksums before launching. The schedule is future-dated and paused at cleanup. This replay checks the displayed notification window and the member's decision path. It has no push subscription or receiver. [Released notification contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/notifications-and-quiet-hours.en.md)
