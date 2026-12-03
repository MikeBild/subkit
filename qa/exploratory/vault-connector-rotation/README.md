# Vault-backed connector replacement

An administrator runs one approved read, replaces the connector credential through Cockpit, then runs the same approved workflow version again. A dedicated loopback receiver compares two random nonsecret fixture identifiers in memory and records only the generation labels. The receiver accepts only the fixture's read path. The workspace uses the offline mock provider and disposable local storage.

A fresh Cockpit context and a separate readback key verify the stored credential summary and Vault metadata. The item ID must stay stable and its version must advance by one. No value is revealed. The replacement screenshot masks the credential input. [Released Vault contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/reference-vault.en.md)

```bash
npm ci --prefix qa
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/vault-connector-rotation/run.sh /tmp/vault-rotation-evidence
```

Use an empty evidence directory and managed Linux with Chromium, Node, Python, OpenSSL and Docker Compose. `QA_VAULT_ENGINE_CACHE` can supply the released engine binary. The script checks it against the signed manifest before use.
