# Replace a pending member invitation and join in the browser

Run on managed Cloud Linux from the QA root. Install the QA Playwright dependency with `npm ci --prefix qa` and provide system Chromium, Docker Compose, jq and OpenSSL.

```sh
QA_COCKPIT_RESTART_SETUP="$PWD/qa/exploratory/member-invitation-replacement/prepare.mjs" \
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/installed-cockpit-positive/run.sh .runtime/member-invitation-replacement \
  "$PWD/qa/exploratory/member-invitation-replacement/journey.mjs"
```

The signed Engine uses disposable Postgres and object storage. The released settings API saves hosted browser identity for this isolated Engine and the runner restarts the same verified binary. Workspace self-registration stays disabled. The administrator configures a loopback OIDC fixture using the released settings API. Separate Chromium contexts represent the administrator, invitee and independent invitation previews. The admin creates two named invitations through People, copies links using the product's copy buttons and regenerates one through **Send invitation**. The invitee uses the browser OIDC flow and performs a first Chat action using the bundled offline mock. The provider issues real fixture authorization codes and enforces PKCE. It has no real accounts. Invitation secrets, copied URLs, authorization codes and API keys remain in memory. Captures mask inputs. The runner removes only its owned resources.

[Released invitation contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/reference-pair-invites-pause.en.md#send-an-invitation)
