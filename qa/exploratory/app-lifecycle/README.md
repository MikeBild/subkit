# Inspect and roll back a deployment app

Run on managed Linux with the QA Playwright dependency, Chromium, Docker and resolved `QA_RELEASE` metadata.

```bash
bash qa/exploratory/app-lifecycle/run.sh /absolute/path/to/empty-output-directory
```

The harness verifies the signed Engine, Linux CLI and Compose inputs. It creates two similar product IDs with separate OIDC audiences and caller identities. A loopback issuer serves an ephemeral public key and a loopback receiver logs synthetic order-policy outcomes. No external sign-in provider or business service is used. The business ledger query is read-only and scoped to the replay's two product IDs.

The inspection runs the signed `apps list`, `apps show` and `users list --app` commands. It compares the app summaries and detail records with HTTP, checks the exact user and workflow separation, and independently reconciles each committed budget unit.

The rollback exercises the newer policy, revokes the current approval using a human's visible Cockpit action, rolls product/provider settings back to their saved values, restores the earlier workflow via signed CLI history and restore, and re-enables the deployed settings. The same synthetic app caller retries during the interruption and after a new approval. The similarly named second app remains a live control.
