# Signed Slack operator recipes

On managed Linux, verify the tagged product `templates.json` against the v12.1.6 Git blob. Use the shared signed Cockpit launcher and QA Playwright with Chromium.

```sh
export QA_RELEASE_TAG=v12.1.6
export QA_SLACK_TEMPLATES=/absolute/path/to/tagged/templates.json
r=$(mktemp -d)
GITHUB_OUTPUT="$r/output" QA_RUNTIME="$r" python3 qa/release.py resolve-tag "$QA_RELEASE_TAG"
export QA_RELEASE="$(sed -n 's/^release=//p' "$r/output")"
bash qa/exploratory/installed-cockpit-positive/run.sh /path/to/empty-output \
  "$PWD/qa/exploratory/recipes-slack-operator/journey.mjs"
```

The harness checks recipe identity and live catalog parity, saves exact stock steps and records the resulting workflow and version IDs. Each saved workflow is reviewed in signed Cockpit and then invoked as a separate member. Bound variants explicitly attach the same connector and have their own saved versions and receipts. The receiver returns Slack-style HTTP 200 envelopes with `ok` and rejects requests without the disposable credential.

The fixture keeps two similarly named channels. Its independent state proves that post and edit share the exact timestamp after the configured wait, that the intended member joins the newly created channel, and that history contains only the selected channel's message. The existing incident-announcement goal does not receive duplicate catalog credit. Everything stays on owned loopback services.
