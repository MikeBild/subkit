# Restore a workspace source after a member handoff

Run on managed Cloud Linux with Docker Compose, system Chromium, OpenSSL and the QA dependencies installed with `npm ci --prefix qa`. Run from the repository root and supply an empty evidence directory.

```sh
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/installed-cockpit-positive/run.sh \
  .runtime/knowledge-restore-handoff \
  "$PWD/qa/exploratory/knowledge-restore-handoff/journey.mjs"
```

The shared signed Cockpit runner verifies the release manifest and binaries, starts an isolated engine on loopback and removes only its own resources. The bootstrap account acts as curator. A separately invited ordinary member creates a real Cockpit conversation for each of two sources. The bundled mock supplies deterministic conversation replies. The assertions compare persisted messages, source usage links and search hits independently of reply text.

The scenario tests rollback after a handoff. It seeds a replacement through the public source API, then restores the original through Cockpit. A freshly signed-in member checks that the restored text replaces the outdated index hits, the unrelated comparison source still matches, and the linked handoff still opens the same stored messages. A second conversation about the comparison source acts as the negative control.

[Released source maintenance guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md)
