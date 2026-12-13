# Cockpit side panel across same-titled connectors

The active catalog retired these three journeys after #1090 removed the side panel. Each case required a panel-only interaction on the current connector: a bound chat transcript, the Details tab or the History tab. The harness below documents the earlier release.

In managed Cloud Linux, install the QA Playwright dependency with `npm ci --prefix qa` and use system Chromium, Docker Compose, jq and OpenSSL. Run from the QA root.

```sh
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/installed-cockpit-positive/run.sh .runtime/cockpit-object-context \
  "$PWD/qa/exploratory/cockpit-object-context/journey.mjs"
```

The signed runner provisions a disposable native engine and cleans up its database and object store. The operator compares actual Cockpit pages against independently fetched connector IDs and audit events. Two same-titled HTTP connectors are created with different slugs, environments and modification histories. They use reserved example addresses and no probes or writes are sent to those addresses. The bundled offline mock allows side chat to finish. The test inspects the browser's actual connector-bound turn and the saved per-connector conversation over HTTP.

[Released Cockpit navigation guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/find-your-way-in-the-cockpit.en.md)
