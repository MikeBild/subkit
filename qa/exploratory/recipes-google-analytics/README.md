# Signed GA4 analyst replay

Run on managed Linux with the shared signed Cockpit launcher, Chromium and Playwright. Use the exact tagged `apps/engine/src/connectors/templates.json` and verify its Git blob at the product commit before handing it to the harness. The released catalog API must return identical workflow definitions.

```sh
export QA_RELEASE_TAG=v12.1.6
export QA_GA4_TEMPLATES=/absolute/path/to/tagged/templates.json
resolve_dir=$(mktemp -d)
GITHUB_OUTPUT="$resolve_dir/output" QA_RUNTIME="$resolve_dir" python3 qa/release.py resolve-tag "$QA_RELEASE_TAG"
export QA_RELEASE="$(sed -n 's/^release=//p' "$resolve_dir/output")"
bash qa/exploratory/installed-cockpit-positive/run.sh /absolute/path/to/empty-output \
  "$PWD/qa/exploratory/recipes-google-analytics/journey.mjs"
```

Top Pages selects the second synthetic property and ranks by page views. Traffic Sources selects the first property and compares sessions by acquisition source. The receiver implements GA4 Data API v1beta report shape, dates, dimensions, metrics and ordering with two independent synthetic data sets. It accepts only a disposable fixture bearer value and journals the auth match without recording credentials. No Google accounts, OAuth exchange or real Analytics requests are needed.

The stock workflow keeps the exact shipped steps and input contract. A diagnostic bound variant changes the request binding separately. A reviewed activation is followed by a real Cockpit Run once when required for a dynamic request. The provider journal, persisted run and visible result are checked separately.
