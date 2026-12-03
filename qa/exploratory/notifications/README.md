# Member notification lifecycle on managed Cloud Linux

Run from the repo root with Docker Compose, Python 3, Node.js, jq and OpenSSL.

```sh
bash qa/exploratory/notifications/run.sh
```

The runner starts a unique loopback-only Compose project with ephemeral keys,
fresh volumes and the mock model provider. It checks the release CLI checksum,
the running image and configuration digest, and both binary versions against
the existing v12.1.6 release record. The runner prints the evidence directory
and tears down only resources carrying this Compose project name.

The admin invites a synthetic member and issues a member-owned API key. The
member runs a deliberately failing transform through the documented execution
API. The engine's default CLI notification rule delivers the actionable
`execution.failed` event. Correlation uses the execution ID, not an inbox
count alone. The regression exercises the original harness snapshots, pause
and independent readback, retention and new delivery during pause, resume,
the CLI's local last-seen cursor, and server-side per-user read state across
separate CLI processes and homes.

The pause contract and its scope come from the
[v12.1.6 notification pause reference](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/reference-pair-invites-pause.en.md).
The CLI behavior is described in its
[released command definitions](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/subkit/src/commands/notifications.ts).
The fixture uses the
[default CLI rule](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/notifications/default-cli-rule.ts)
and the engine's public HTTP execution and inbox routes. The pause suppresses
personal push and desktop banners. The shared inbox still receives actionable
items. This CLI/HTTP shard exercises the shared inbox and personal pause state.
