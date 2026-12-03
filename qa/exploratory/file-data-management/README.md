# First-party file stewardship

The cases use real synthetic files and the released CLI and Cockpit. The published feature list and tagged CLI expose file management. They expose no native managed-table CRUD surface. Airtable recipes are outside this run.

- **Classification:** Move one file by its stable ID. Reopen the category URL produced by its Cockpit filter and verify the old and new views against persistent metadata and file bytes. Other category members are controls.
- **Handoff:** Export only files from a handoff category. Open the resulting ZIP using an independent Python consumer, verify its checksum and contents, and retain the exact archive.
- **Owner scope:** Traverse the CLI result one page at a time for one owned connector. Cross-check exact attachment IDs against the API and a sibling owner's result.
- **Retirement:** Confirm deletion of a versioned file through Cockpit and verify that its earlier and current content can no longer be retrieved. The retained sibling remains byte-identical. Current-content readback is recorded separately against public issue #512.

[Tagged feature inventory](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/features.en.md#L90-L99) · [Packaged category exports](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/use-the-subkit-cli-on-your-machine.en.md#L109-L151) · [Version retention and deletion](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md#L64-L80) · [Tagged CLI file commands](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/subkit/src/commands/files.ts)

Run the regular four-case Managed Linux release suite with:

```sh
bun qa/runner/cli.ts run --target main --suites file-data-management
```

The suite uses one disposable signed stack. Each assertion creates distinct file fixtures.
The earlier split-batch mode remains available for diagnosis. Run those batches serially from QA main on managed Linux with Docker Compose, Chromium, OpenSSL, jq, Python and `npm ci --prefix qa`.

```sh
export QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}'
export QA_PLAYWRIGHT_MODULE="$PWD/qa/node_modules/playwright/index.mjs"
for batch in classification lifecycle; do
  QA_FILE_BATCH="$batch" bash qa/exploratory/installed-cockpit-positive/run.sh \
    "$PWD/.runtime/file-data-$batch-$(date -u +%Y%m%dT%H%M%SZ)" \
    "$PWD/qa/exploratory/file-data-management/journey.mjs"
done
```
