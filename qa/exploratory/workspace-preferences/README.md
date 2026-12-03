# Workspace timezone and personal override

Run on managed Linux from the private QA repository root.

```sh
bash qa/exploratory/workspace-preferences/run.sh
```

The replay resolves the signed v12.1.6 release and starts a loopback Compose project with a fresh synthetic admin, existing member, and new member. The actual browser timezone is UTC. A shared, short work window provides the same downstream indicator on both members while their effective zones differ. The personal zone is selected via the shipped Notifications settings. The workspace zone is changed in the workspace settings. Independent HTTP reads and fresh signed-in browser contexts verify both. No notification is dispatched.

The scheduling check creates independent harmless workflow drafts, activates each through the released browser-session endpoint, then uses the Cockpit Schedule form and an independent schedule read. Schedules are future-dated and deleted after the checks. The exit trap removes the project and credentials.

The released workspace page supports name, timezone, generated-text language and branding. The profile has a separate Cockpit language preference. No workspace working-week editor was present in the released workspace panel. The product exposes working days in personal notification settings. The prior quiet-hours, branding and cost journeys remain controls outside this replay's denominator.

[Released notifications and quiet-hours guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/notifications-and-quiet-hours.en.md)
