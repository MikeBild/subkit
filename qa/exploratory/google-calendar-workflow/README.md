# Google Calendar dispatch workflow

Run in managed Linux with the signed release resolver and Chromium.

```bash
QA_RELEASE='<resolved release JSON>' \
QA_PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
bash qa/exploratory/installed-cockpit-positive/run.sh /absolute/empty/output \
  "$PWD/qa/exploratory/google-calendar-workflow/journey.mjs"
```

The fixture owns its OAuth client, consent origin, calendar store, and
read-only inspection endpoint. A genuine approved workflow creates the
event. The independent inspection checks the target and sibling calendars,
content, IANA time zone, and UTC and local times.

Set `QA_CALENDAR_READ=1` for the paginated dispatch handoff report.
Set `QA_CALENDAR_SERIES=1` for the recurring briefing occurrence report.
Run each in its own empty evidence directory. Both read cases compare
the complete fixture state before and after and verify the saved report
on the reloaded Cockpit run detail.

Set `QA_CALENDAR_RESCHEDULE=1` to move a single stored event and verify its
identity, unchanged fields and neighboring events against the independent store.
