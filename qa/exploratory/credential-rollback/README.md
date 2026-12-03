# Cockpit HTTP connector credential recovery

On managed Linux with Docker Compose, Node.js, Chromium and Playwright, supply
the published release JSON accepted by `qa/release.py` in `QA_RELEASE`, then run:

```sh
qa/exploratory/credential-rollback/run.sh /path/to/empty-evidence-directory
```

Optionally set `QA_PLAYWRIGHT_MODULE` to the absolute path of Playwright's
`index.mjs`, `QA_CHROMIUM_EXECUTABLE` to the browser binary, or
`QA_VAULT_ENGINE_CACHE` to a downloaded release binary. The launcher verifies
the release checksum signature and verifies both the Compose file and engine
against it. The evidence records the release, run results and cleanup.

The fixture uses one disposable workspace, two HTTP connectors and two
already-approved read workflows. All provider traffic goes to a loopback
fixture, and the production environment label is part of that disposable
workspace. The browser replaces a dev credential with a value the provider
rejects, then a fresh Cockpit session restores the original value using the
same Replace action. The API polls execution results and reads Vault metadata.
The provider independently records which generation each environment used.
