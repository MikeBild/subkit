# Personal notification pause on a live Cockpit stream

Run on managed Linux with Docker Compose, Chromium and Playwright.

```bash
bash qa/notification-pause/run.sh /absolute/path/to/empty-output-directory
```

The signed Engine serves Cockpit. A member changes their indefinite pause through Notifications → More, and later uses the visible Resume control. The replay observes the member's existing Cockpit SSE response by cloning it in the browser. The application receives the original stream. A second real member provides an independent, unpaused stream control. A separate admin creates real pending two-person approval requests through the released human-session API. Their contents are omitted from the event receipts.

The short absolute pause uses the documented person API because Cockpit's time presets are one hour and tomorrow. Both clocks remain real. New approvals are sampled after the documented 30-second cache window. The browser is refreshed separately after the live measurements. This suite measures stream classification, Needs you, preference readback and self-attributed audit. Browser-device push and Desktop banners are outside its scope.
