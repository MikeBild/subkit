# QA-14525 cockpit journeys

Launcher suite `launcher-qa14525-cockpit` (`qa/journeys/catalog.json`):

- `chat-member-finds-task-run-only-via-task`
- `chat-member-renew-personal-rule-and-verify-expiry`
- `cli-clipper-install-update-preserves-and-selects-profile-destination`
- `cli-refuse-restore-of-current-file-version`

```sh
bun qa/runner/cli.ts run --target main --only chat-member-renew-personal-rule-and-verify-expiry
bun qa/runner/cli.ts run --target main --only launcher-qa14525-cockpit
```

`local.sh` starts one server-mode Engine from the release pin. A missing PostgreSQL, object store or Chromium writes a
blocked verdict per selected journey and exits 77. The harness must be committed before a run. `journey.mjs` does the
I/O, `cases.mjs` holds the criteria and the pure verdicts, `notes.mjs` the scripted model and the notes service.

1. **Task run conversation.** A member with one ordinary conversation starts a task run. The chat list must show exactly
   that one conversation, before and after the run is opened through **Runs** and **Open conversation**.
2. **Renew a personal rule.** The member signs in through a local OIDC provider and allows the same note twice, which is
   the only way SubKit offers a rule, then saves it. **Renew** must set the same rule to 90 days after the click. Saving
   also sets 90 days, so the journey waits five seconds before it renews. A second key reads the rule, the owner reads the
   audit trail, and the notes service must receive nothing more.
3. **Clipper installations.** Two CLI profiles name the same Engine as `127.0.0.1` and `localhost`. Before the update one
   installed file is made stale, so an update that does nothing fails. The installations are read from disk and compared
   with the released archive. The journey does not load the extension into a browser; it opens every configured address.
4. **Restore of the current version.** The CLI restores version 2 while it is current. Its output carries the code, the
   Engine log the HTTP status. Another member reads history and bytes, in a browser session because an API-key download
   waits for an Egress approval. Restoring version 1 is the positive control.
