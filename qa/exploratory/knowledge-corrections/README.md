# Curator correction, citation and retirement on v12.1.6

Run from the private QA repo root on managed Cloud Linux with Docker Compose,
Node, Python, jq, OpenSSL and the shared QA Playwright Chromium installation.

```sh
(cd qa && npm ci && npx playwright install chromium)
bash qa/exploratory/knowledge-corrections/run.sh
```

The released Compose and CLI checksums are verified against signed release
manifests. The engine runs with fresh, loopback-only resources and the mock
model. Synthetic workspace credentials and browser sessions are ephemeral.

A curator corrects a factual reimbursement rule via the public content API
using its observed version. A fresh Cockpit session reads public search hits,
comparing source identity, chunk ID, path and cited snippet before and after.
The old version stays readable in history. The curator opens the real Restore
confirmation and cancels it, then verifies the corrected version remains
published. Retiring the source through the supported inactive status removes
it from search while preserving content and history in a third session.

Package portability is documented separately. The released import guide
describes a plan followed by confirmation and states that imported knowledge
arrives as a proposal needing review. This test uses in-place source
maintenance and search. It does not treat a package import or an AI-generated
briefing as evidence of publication.

This extends the existing source edit/restore and CLI lifecycle checks with
citation convergence, cancellation and non-destructive retirement. No new
end-user catalog entry is created for the existing mechanics.

[Source maintenance](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md) · [Export and import guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/use-the-subkit-cli-on-your-machine.en.md) · [Public API](https://github.com/MikeBild/subkit/blob/v12.1.6/packages/cli-core/src/engine-api/openapi.json)
