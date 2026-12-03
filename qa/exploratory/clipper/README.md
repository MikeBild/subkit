# Clipper to knowledge regression · v12.1.6

Run from a private QA checkout in managed Linux with Docker Compose, Chromium, Node, npm, Python, GitHub CLI and network access to the release and image registries.

```bash
QA_CLIPPER_ROOT=/workspace/work bash qa/exploratory/clipper/run.sh
```

The runner prints the evidence directory. It binds the Engine, database and HTML fixture to loopback, uses fresh credentials and a unique Compose project, and removes the project's containers, volumes, network and browser profile on exit. The release SHA-256 values pin the ZIP, CLI, standalone engine and Compose file. The runtime checks the image and measures the binary actually running in the engine container.

The journey tries the unmodified extension in a disposable Chromium profile. It opens the released popup document in a test tab aimed at the synthetic fixture. Toolbar and context-menu activation are outside this harness. On an engine host-permission prompt, a supported headed Chromium session can accept the disposable loopback permission by setting `QA_HEADED=1` with its normal `DISPLAY` and `XAUTHORITY` configured. The script leaves managed browser policy in force.

When Chromium cannot load the extension, the fallback submits the known title, selected fixture text and source URL through the released Engine HTTP Intake API. The released CLI's `clipper install` only unpacks the extension. The HTTP fallback checks idempotency by repeating one request ID, then records the distinct result with a fresh ID without assuming browser-equivalent semantics.

A separately credentialed member verifies persistence via reads. A curator tests correction, discard and restore. The member prepares a deterministic draft via the product API and a signed-in curator attempts confirmation in Cockpit. The fallback for UI confirmation is the released HTTP endpoint with the genuine Cockpit session and CSRF token, recorded separately. The test does not require an external LLM. It checks the actual stored source title and document in a member read and asserts that the submitted proposal was outside knowledge search until human confirmation. Credentials and raw diagnostics stay out of published evidence.

Expected behavior is defined in the released [Web Clipper guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/web-clipper.en.md) and [Inbox review guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/collect-ideas-and-turn-them-into-knowledge-or-skills.en.md).
