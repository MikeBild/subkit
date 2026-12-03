# Signed Linux executable MCP fallback

This is a **supplemental functional proof**, intended only when the Docker MCP
deployment suite has a documented infrastructure failure. It does not exercise
the released Docker Engine deployment, cannot settle a Docker gate, and must
not change catalogue totals or scheduled-suite status.

It reuses the standard `qa/smoke.mjs mcp` business assertions:

1. normal synthetic workspace bootstrap;
2. MCP `initialize` protocol negotiation;
3. `tools/list` discovery of `whoami`;
4. authenticated `tools/call` for `whoami`, with actor, tenant and product matched against the authenticated HTTP identity.

The substrate is the signed release `engine_linux_x64` launched as a native
loopback process by `qa/task-budget/run.sh`, with disposable PostgreSQL and
object storage. The script verifies the Engine against the signed release
manifest before launch. Docker is used only for disposable dependencies, not
for the Engine under test.

## Managed-Linux invocation

Use a fresh empty output directory and an already resolved published release:

```sh
QA_RELEASE_TAG=v12.1.6 \
  bash qa/task-budget/run.sh /path/to/empty-evidence mcp-signed-executable-fallback
```

The retained evidence must include:

- `release-verification.json` — signed release and Engine digest;
- `mcp-signed-executable-fallback.json` — substrate classification and child
  exits;
- `spec-results.json` — assertion record emitted by the existing smoke code;
- `engine.jsonl` and `teardown.json` — sanitized runtime and cleanup
  receipts.

A result is usable only if all standard smoke child exits are zero, the
classification remains `supplemental_mcp_functional_proof`, and teardown is
verified. A result from this path must be reported alongside—not as a
replacement for—the failed Docker-specific MCP observation.
