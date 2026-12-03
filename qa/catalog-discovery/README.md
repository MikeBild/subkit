# Cockpit workflow catalog discovery

Run from the private QA checkout on managed Cloud Linux with Docker Compose, Node, Playwright and Chromium:

```sh
bash qa/catalog-discovery/run.sh /tmp/subkit-catalog-discovery-evidence
```

Use an empty output directory. This starts the signed v12.1.6 Linux engine and embedded Cockpit on loopback with two synthetic no-connector workflows, an owner and a separate Member. The API prepares and activates the two fixture versions. Cockpit performs catalog search, hit selection, metadata rename, Switch off, Disabled filtering and Switch on. Independent HTTP reads verify the original IDs, definition content, lifecycle and version history. The runner records HTTP paths and statuses, screenshots and project-scoped cleanup.

The released Workflows catalog exposes search through the documented `GET /v1/workflows` contract, with name, slug, description and category matching in the release. The Disabled operating status maps to archived lifecycle. This is catalog discovery coverage. The prior authoring, rollback, run-history and knowledge tests exercise other surfaces.

- [Released Cockpit catalog](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/cockpit/src/pages/catalog.tsx)
- [Released workflow list API](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/api/operations/workflows.ts)
- [Released catalog matching](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/workflows/catalog-view.ts)
