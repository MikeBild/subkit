# Local workspace move (Linux harness)

This is a **non-native** release test. It exercises the separately shipped Engine
local-workspace mode on a managed Linux computer, not SubKit Desktop or Electron.

The source must be a signed Engine started with:

```
SUBKIT_DEPLOYMENT_MODE=local_workspace
SUBKIT_LOCAL_PORT=<loopback-port>
```

The launcher protocol writes a ready line and receives exactly one JSON stdin line
containing a generated launch secret. The journey then creates a local owner session,
creates one synthetic operator skill, calls
`POST /v1/local-workspace/move-to-server` with that launch secret, imports the
returned ZIP into a different signed server-mode Engine, and reads the exact source
and target skill body. A pass therefore requires an actual ZIP, target install and
both readbacks; it is not a generic package/file-transfer credit.

Expected environment (provided by the managed launcher): `QA_LOCAL_SOURCE`,
`QA_TARGET_BASE`, `QA_LOCAL_LAUNCH_SECRET`, `QA_TARGET_BOOTSTRAP`, `QA_CLI`,
and an empty `QA_WORKSPACE_MOVE_OUTPUT`.

```
node qa/local-workspace-move/journey.mjs
```

The next managed execution must retain the signed release resolver output, sanitized
source/target runtime logs and `spec-results.json`. A Linux run cannot validate
Desktop dialog rendering or macOS launcher integration.

## Managed replay

```sh
bash qa/local-workspace-move/run.sh /path/to/empty/evidence
```

The launcher verifies the release, reuses the operator fixture, and provisions
separate PostgreSQL clusters, a source filesystem object store, and a target S3 bucket. It generates
disposable process credentials and sends the source launch secret once on stdin
after the source emits its ready event. It records only sanitized observations.
The ZIP and CLI home are temporary.

For a constrained managed worker, supply `QA_MOVE_ENGINE_BINARY` and
`QA_MOVE_CLI_BINARY` to reuse cached release files. Both are checked against
the freshly verified signed manifest. An extracted PostgreSQL 17 installation
can be provided by setting `QA_MOVE_PG_ROOT` to its `usr` directory.
With that option, the launcher uses two private loopback clusters directly
instead of allocating Docker containers. `TMPDIR` can select an appropriate
local scratch filesystem for those clusters.

The journey checks that the actual move ZIP previews a new skill without
changing the target skill listing, applies the import through the signed CLI,
and reads the exact skill body from both Engines after the import.

## Local operator journeys

Run `bash qa/local-workspace-move/run.sh <empty-evidence-directory> local-workspace-operator`
with the same optional verified asset and PostgreSQL inputs. This mode needs
only the signed source Engine. It skips the AI setup write before running a
saved non-AI dispatch workflow, reads the output through a fresh installation
session, then configures a loopback synthetic OpenAI-compatible model server
through the supported launcher route. The independent fixture journal records
the no-tools and tool-capable probes and identifies the marked streaming chat.
The chat response is read back through a separate installation session. These
are Engine-level operator results on Linux.
