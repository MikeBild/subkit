# Signed Vercel deployment decisions

On managed Linux, get the tagged product templates and verify their Git blob against the v12.1.6 product commit. Then run with the shared signed Cockpit launcher and installed Chromium and Playwright.

```sh
export QA_RELEASE_TAG=v12.1.6
export QA_VERCEL_TEMPLATES=/absolute/path/to/templates.json
r=$(mktemp -d)
GITHUB_OUTPUT="$r/output" QA_RUNTIME="$r" python3 qa/release.py resolve-tag "$QA_RELEASE_TAG"
export QA_RELEASE="$(sed -n 's/^release=//p' "$r/output")"
bash qa/exploratory/installed-cockpit-positive/run.sh /path/to/empty-output \
  "$PWD/qa/exploratory/recipes-vercel/journey.mjs"
```

The receiver implements GET projects (v10), deployments (v7) and deployment detail (v13) on loopback. Two synthetic teams have projects named storefront. The recipes accept a project ID or deployment ID where applicable. They expose no team, target or status input, so the receiver distinguishes the synthetic teams by the saved fixture credential and the operator uses the returned records to decide which production deployment is healthy.

Each stock definition keeps the shipped steps. Separately bound drafts attach the same connector with a bounded request definition. An administrator reviews each version and a separate member runs it through Cockpit. The receiver records bearer presence and fixture scope without recording the value. Run details and step outputs are independently read over HTTP and reopened in a fresh Cockpit tab.
