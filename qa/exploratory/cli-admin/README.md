# Signed CLI administration jobs

Run on managed Linux with Docker Compose, Node, Python, OpenSSL and curl. Resolve the published release with `qa/release.py` and pass the resolved metadata as `QA_RELEASE`.

```sh
bash qa/exploratory/installed-cockpit-positive/run.sh /path/to/empty-output \
  "$PWD/qa/exploratory/cli-admin/journey.mjs"
```

The shared launcher verifies the signed Engine, CLI and Compose assets and cleans up its project. The driver invokes the native CLI with a disposable home and API credential. Independent HTTP requests read the service identity roster, the assigned reporting role and the outbound subscription. A freshly authenticated fixture member also reads the intended inventory workflow. Both subscription records remain inactive. Their reserved-domain destinations are never contacted.

- [System accounts command](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/subkit/src/commands/system-accounts.ts)
- [Role commands](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/subkit/src/commands/rbac.ts)
- [Subscription commands](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/subkit/src/commands/subscriptions.ts)
