# Clipper managed-browser preflight and CLI destination selection

Run on managed Linux with Docker Compose, Node, Playwright, Chromium and unzip.

```sh
npm ci --prefix qa
bash qa/task-budget/run.sh /path/to/empty-output-directory clipper-managed
```

The signed Engine serves the official Clipper ZIP. The replay checks it
against the signed release manifest and tries to load those unmodified bytes
in a fresh managed Chromium profile. It records the effective extension
policy and whether the release service worker registered.

The CLI branch checks the supported installation path with two authorized
profiles using different loopback addresses of the same disposable Engine.
A fresh install follows the active profile, an update preserves the original
destination, and a new custom directory can use an explicit override without
changing either other install. Installed assets must match the release ZIP.
The generated install config must contain only the Engine URL. CLI
installation provides no evidence of collection or knowledge confirmation.

To reproduce the managed browser blocker without repeating the CLI fallback
or creating intake records:

```sh
QA_CLIPPER_PROBE_ONLY=1 bash qa/task-budget/run.sh /path/to/empty-output-directory clipper-managed
```

The browser-only probe exits 77 after recording a confirmed install-policy
block. Its evidence separates extension loading from the unexecuted
researcher, curator, category-relaunch and whole-page steps.

For the headed preflight, use a disposable graphical display and add
`QA_CLIPPER_HEADED=1 DISPLAY=<display>` to the probe-only command. If
Chromium opens an administrator-denial dialog, capture the dialog and
dismiss it to let the policy and service-worker checks finish. The probe
never invokes extension code or substitutes an API capture for a toolbar
or context-menu action.
