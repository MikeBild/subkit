# Web Clipper installation preflight

Use a managed Cloud Linux QA checkout. Resolve the published release with the shared `qa/release.py resolve-tag` command and verify the official `subkit-clipper.zip` against the signed release manifest. Unpack it into a disposable directory without modifying its files.

Install the pinned Playwright dependency with `npm ci --prefix qa`. Run:

```bash
node qa/exploratory/clipper-browser/preflight.mjs /path/to/unpacked-zip /path/to/evidence
```

The script uses managed Chromium with a fresh profile, checks whether the released worker and extension card appear, records the effective extension blocklist row when present, and automatically closes the browser and removes the profile. `QA_CHROMIUM_EXECUTABLE` optionally selects a configured Chromium binary and `QA_HEADED=1` uses a configured graphical session. This is an installation diagnostic. It creates no Intake data.
