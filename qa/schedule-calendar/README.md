# Schedule calendar exceptions and approval renewal

Replay on managed Linux with Docker Compose, Node and Chromium.

```sh
npm ci --prefix qa
bash qa/schedule-calendar/run.sh /path/to/empty-output-directory
```

The runner launches the signed v12.1.6 Engine and Cockpit on loopback. A synthetic workflow returns 17 and uses no connectors. The schedule uses real one-minute cron in Europe/Berlin. Run away from local midnight so the same date covers the exclusion and the control occurrence.

The test uses public schedule HTTP operations for setting and clearing a date exception, independent schedule and execution readback, and Cockpit for visible history and authority renewal. It compares persisted approval IDs before opening the dialog, after canceling it and after confirmation. Current fixture authority is time-limited and the stack is disposable. It does not exercise the notification channels or the seven-day clock transition.
