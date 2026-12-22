# desktop-allow-app-from-ask-then-step-runs

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Allowing an app in the ask lets the retried chat step run  
**Who:** Desktop user who lets SubKit act on their Mac from the chat  
**Given:** Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, signed in to a workspace (needs the Engine sign-in fixture of #1566), timestamped Desktop app log and profile files; personal use on, the signed app given Accessibility and Screen Recording (taken back afterwards), one window of a signed third-party app with a team id (Google Chrome on the hosted image) that is not allowed, and a scripted chat model that lists the windows and reads that app's window.  
**When:** Ask the chat to read a window of an app that is not allowed; select Allow in the ask; the chat retries.  
**Read back through:** Signed macOS Desktop via native Accessibility on hosted arm64, with an HTTP readback of the device  
**Status:** automated, known to fail · suite `desktop-nightly` · After Allow the step on the allowed app does not run. On the hosted macos-15 arm64 run 50792458198 (signed Desktop v14.18.6) the ask "Allow SubKit to use “Google Chrome”?" named the app and was answered with Allow; local-allowances.json recorded com.google.Chrome with team id EQHXZ8M8AV and GET /v1/devices allowance_counts.app went from 0 to 1. The computer_snapshot of the Chrome window w-65 that the ask had held then returned ok false, status failed, error_code helper_action_not_supported, “The app refused the action. Nothing was sent.”, and read no window: the Desktop's native helper refused to read the window of the app the person had just allowed.

**Then (acceptance criteria):**

1. The ask names the app.
2. After Allow the retried step runs.
3. The app keeps its signed identity in the allowances.

Harness: [`qa/desktop/nightly/journeys.py`](../../../qa/desktop/nightly/journeys.py)
