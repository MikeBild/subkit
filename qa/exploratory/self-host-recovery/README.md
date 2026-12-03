# Replay self-host backup and recovery

Run on managed Linux with Docker Compose, Chromium, Node, npm, OpenSSL, Python, jq and authenticated GitHub CLI. No existing installation is needed. The runner downloads the pinned v12.1.6 release artifacts, uses fresh Compose project names and disposable loopback ports, and takes the PostgreSQL and object-volume backups described in the release docs.

```bash
bash qa/exploratory/self-host-recovery/run.sh
```

The runner prints the evidence directory. By default it removes the two synthetic Compose stacks, their volumes and networks, the protected credentials and encrypted backup files when it exits. It uses distinct source and target directories and sets the target network to internal before any target service starts. The missing-key test withholds the key only from the target Engine before restarting it with the preserved key.

The normal readback uses a fresh Cockpit member login, a separate member credential for HTTP and CLI reads, and an authorized CLI Vault reveal whose plaintext stays in process memory. The fixtures and all credentials are synthetic. Only the sanitized evidence files belong in a report. [Release procedure](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/run-the-engine.en.md#backup-and-recovery)
