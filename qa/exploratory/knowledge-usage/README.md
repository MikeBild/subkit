# Knowledge-source Usage replay

Use a fresh synthetic v12.1.6 managed Linux tenant. Resolve the signed release with `qa/release.py resolve-tag` and run the verified Compose file on loopback with its resolved image digest. Supply the isolated bootstrap key and install the pinned Playwright package with `npm ci --prefix qa`.

```sh
QA_BASE="$QA_BASE" QA_RUNTIME="$QA_RUNTIME" SUBKIT_BOOTSTRAP_KEY="$SUBKIT_BOOTSTRAP_KEY" \
  node qa/exploratory/knowledge-usage/journey.mjs
```

The runner uses Chromium and the bundled offline mock provider. It captures the two source-reference threads, the Usage rows and an independent authenticated HTTP projection. The run writes evidence beneath `QA_RUNTIME/evidence`. Tear down only the isolated Compose project and delete its private bootstrap environment afterward.
