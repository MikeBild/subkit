# Signed paid checkout solution

Run on managed Linux with Chromium, Playwright and the shared signed Cockpit launcher. Get `apps/engine/src/connectors/solutions.json` at the exact v12.1.6 product commit. The probe compares its stock steps and webhook trigger to the live recipe pack.

```sh
export QA_RELEASE_TAG=v12.1.6
export QA_PAYMENT_SOLUTIONS=/absolute/path/to/tagged/solutions.json
r=$(mktemp -d)
GITHUB_OUTPUT="$r/output" QA_RUNTIME="$r" python3 qa/release.py resolve-tag "$QA_RELEASE_TAG"
export QA_RELEASE="$(sed -n 's/^release=//p' "$r/output")"
bash qa/exploratory/installed-cockpit-positive/run.sh /path/to/empty-output \
  "$PWD/qa/exploratory/payment-grants-access/journey.mjs"
```

The stock workflow is installed using the released route and recipe provenance within a signed-in Cockpit session. The stock and configured workflows use different inbound webhook routes. A synthetic sender posts a correctly signed Stripe checkout event to each owned loopback hook. The provider fixtures independently verify checkout lookup, entitlement and MIME recipient. Sources and journals omit connector credentials, webhook secrets and signature values. The configured control requests ordinary scoped authority before any payment event. No external Stripe, payment, account or mail services are used.
