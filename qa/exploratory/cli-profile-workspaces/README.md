# CLI profile switching across two signed Engines

On managed Linux, use the signed v12.1.6 Compose asset for two fresh, loopback-only projects. Use distinct ports, bootstrap tokens, database passwords, master keys and project names. Resolve the tag using the QA release resolver and download the verified `subkit-linux-x64` into the runtime. Keep each project's private bootstrap environment in `QA_RUNTIME/a.env` or `QA_RUNTIME/b.env`, with `SUBKIT_HOST_PORT` and `SUBKIT_BOOTSTRAP_KEY` set. Install Python `pexpect` if needed.

```sh
QA_RUNTIME="$QA_RUNTIME" python3 qa/exploratory/cli-profile-workspaces/journey.py
```

The script provisions colliding workflow names and slugs in two real Engines, signs in via released CLI, then switches and retires profiles. Each CLI invocation starts with the same isolated synthetic home in a fresh process. Independent HTTP verifies each workflow by ID and stored description. The deletion step answers the normal terminal prompt for a locally created profile. The initial automatic `default` entry is covered explicitly, along with the sole-survivor case. Credentials are masked in retained commands. The isolated home is removed at exit. Tear down both disposable projects and their private environment files after the run.
