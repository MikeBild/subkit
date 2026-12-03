# Signed Gmail invoice filing solution

Use managed Linux, the shared signed Cockpit launcher, and the tagged `apps/engine/src/connectors/solutions.json` checked out at the exact release commit.

```sh
export QA_RELEASE_TAG=v12.1.6
export QA_INVOICE_SOLUTIONS=/absolute/path/to/tagged/solutions.json
r=$(mktemp -d)
GITHUB_OUTPUT="$r/output" QA_RUNTIME="$r" python3 qa/release.py resolve-tag "$QA_RELEASE_TAG"
export QA_RELEASE="$(sed -n 's/^release=//p' "$r/output")"
bash qa/exploratory/installed-cockpit-positive/run.sh /path/to/empty-output \
  "$PWD/qa/exploratory/invoice-gmail-drive/journey.mjs"
```

The release recipe pack is compared with the tagged workflow. A real signed-in Cockpit session installs the shipped solution with normal recipe provenance and requests bounded authority with the signed Engine's review digest. The untouched solution's absolute Google upload URL is never dispatched. The released review and request refusal are captured before any provider calls.

A separate configured workflow uses the two owned loopback addresses, explicit request boundaries and fixed published sample query and folder values. Its request journal and subsequent independent Drive metadata/media reads are specific to this control. The synthetic Gmail fixture models a matching invoice, its non-PDF sibling and an unrelated message. It returns authentic response shapes and requires each connector's separate generated bearer value, which the evidence omits. The Drive fixture decodes the multipart media, retains its original bytes for fresh readback and records only hashes and metadata. No live OAuth exchange or account is used.
