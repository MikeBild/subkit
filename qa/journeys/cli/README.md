# CLI journeys

189 journeys, 129 automated. Generated from `qa/journeys/catalog.json`.

| Journey | Goal | Status |
|---|---|---|
| [auditor-exports-complete-ledger-beyond-list-ceiling](auditor-exports-complete-ledger-beyond-list-ceiling.md) | Export the complete audit ledger beyond the 500-event list ceiling | automated |
| [catalog-category-clear-purpose-without-moving-members](catalog-category-clear-purpose-without-moving-members.md) | Clear a manually entered category purpose without moving its catalog members. | automated |
| [catalog-category-counts-reconcile-distinct-resource-kinds](catalog-category-counts-reconcile-distinct-resource-kinds.md) | Reconcile shared category inventory totals by resource kind across CLI and HTTP. | automated |
| [category-alias-accepts-eighty-unicode-characters](category-alias-accepts-eighty-unicode-characters.md) | Save an alias at the published character limit even when characters occupy two UTF-16 units. | automated |
| [category-cli-default-identify-intake-content](category-cli-default-identify-intake-content.md) | Kategorieinhalt in der Standardansicht erkennen | automated |
| [category-curator-merge-preserving-target](category-curator-merge-preserving-target.md) | Kategorien zusammenführen und Zielmetadaten bewahren | automated |
| [category-curator-reject-invalid-or-stale-edit](category-curator-reject-invalid-or-stale-edit.md) | Katalog vor ungültigen oder veralteten Änderungen schützen | automated |
| [category-curator-rename-preserving-objects](category-curator-rename-preserving-objects.md) | Kategorie umbenennen und Inhalte bewahren | automated |
| [chat-cli-starts-review-of-selected-same-category-notes](chat-cli-starts-review-of-selected-same-category-notes.md) | Review only selected notes from the same category in chat | automated |
| [cli-abort-running-workflow-retains-completed-checkpoint](cli-abort-running-workflow-retains-completed-checkpoint.md) | Stop a running workflow at an in-flight connector checkpoint | automated |
| [cli-abort-terminal-run-preserves-final-output](cli-abort-terminal-run-preserves-final-output.md) | Avoid a false abort confirmation for an already completed execution | automated |
| [cli-add-profile-preserves-active-selection-until-use](cli-add-profile-preserves-active-selection-until-use.md) | Neues CLI-Profil hinzufügen und aktive Auswahl kontrollieren | automated |
| [cli-admin-delegate-workflow-inventory-read](cli-admin-delegate-workflow-inventory-read.md) | Delegate inventory workflow read to a reporting coworker | automated |
| [cli-admin-provision-named-automation-identity](cli-admin-provision-named-automation-identity.md) | Provision a named automation identity for inventory replenishment | automated |
| [cli-admin-retarget-paused-outbound-subscription](cli-admin-retarget-paused-outbound-subscription.md) | Change a paused outbound subscription destination before rollout | automated |
| [cli-bootstrap-reject-wrong-token-and-retry](cli-bootstrap-reject-wrong-token-and-retry.md) | Reject a wrong bootstrap token and recover setup | automated |
| [cli-category-rename-needs-write-for-affected-intake](cli-category-rename-needs-write-for-affected-intake.md) | Protect intake from a cross-catalog rename without intake write authority | automated |
| [cli-concurrent-file-replacements-retain-three-readable-versions](cli-concurrent-file-replacements-retain-three-readable-versions.md) | Keep both overlapping file replacements and the original readable | automated |
| [cli-correct-invalid-upload-owner-before-transmitting-file](cli-correct-invalid-upload-owner-before-transmitting-file.md) | Correct a malformed file owner before any content is transmitted | automated |
| [cli-deliver-export-with-declared-media-type](cli-deliver-export-with-declared-media-type.md) | Deliver a large JSON export with its chosen media type | automated |
| [cli-deliver-two-distinct-named-documents-in-one-run](cli-deliver-two-distinct-named-documents-in-one-run.md) | Pass the purchase order and matching receipt as two document inputs in one saved run | automated |
| [cli-download-binary-to-slow-pipeline-without-corruption](cli-download-binary-to-slow-pipeline-without-corruption.md) | Deliver an intact binary document to a slow consumer through stdout | automated |
| [cli-download-invalid-destination-reports-recoverable-error](cli-download-invalid-destination-reports-recoverable-error.md) | Recover from an invalid local file-download destination | automated |
| [cli-download-uses-original-unicode-filename-by-default](cli-download-uses-original-unicode-filename-by-default.md) | Download under the original Unicode filename without an output override | automated |
| [cli-execution-window-partitions-offset-boundary](cli-execution-window-partitions-offset-boundary.md) | Partition workflow history at an exact start instant in offset time | automated |
| [cli-expiring-key-recover-scheduled-caller](cli-expiring-key-recover-scheduled-caller.md) | Recover a reporting caller after automatic API-key expiry | automated |
| [cli-file-inventory-recovers-at-maximum-page-size](cli-file-inventory-recovers-at-maximum-page-size.md) | Recover the file inventory at the maximum page size | known failing |
| [cli-force-retransmission-of-known-content](cli-force-retransmission-of-known-content.md) | Force a fresh transfer of a previously delivered file | known failing |
| [cli-issue-least-privilege-key-once](cli-issue-least-privilege-key-once.md) | Issue a read-only inventory key without recoverable plaintext | automated |
| [cli-knowledge-restore-bundle](cli-knowledge-restore-bundle.md) | Recover the original content from a previous knowledge bundle version | automated |
| [cli-knowledge-source-lifecycle](cli-knowledge-source-lifecycle.md) | Create, rename and retire a knowledge source while preserving its identity | automated |
| [cli-operator-recover-mistyped-profile](cli-operator-recover-mistyped-profile.md) | Recover from a mistyped environment switch without losing the active environment | automated |
| [cli-package-transfer-and-reconcile-local-changes](cli-package-transfer-and-reconcile-local-changes.md) | Transfer a workspace package and preserve a local change | automated |
| [cli-recover-from-wrong-workflow-input-type](cli-recover-from-wrong-workflow-input-type.md) | Correct a wrong workflow input type after a refusal | automated |
| [cli-rename-file-at-openapi-unicode-length-limit](cli-rename-file-at-openapi-unicode-length-limit.md) | Recover a valid Unicode file name at the exact character limit | automated |
| [cli-reopen-observation-after-disconnected-workflow-follow](cli-reopen-observation-after-disconnected-workflow-follow.md) | Recover live workflow observation after a stream interruption | automated |
| [cli-reopen-transformed-business-output](cli-reopen-transformed-business-output.md) | Reopen the final transformed dispatch report in a fresh CLI process | spec only |
| [cli-replace-file-at-inline-byte-cap-preserving-history](cli-replace-file-at-inline-byte-cap-preserving-history.md) | Replace a file at the exact inline byte cap and retain its earlier content | automated |
| [cli-resave-identical-workflow-definition-without-version-rotation](cli-resave-identical-workflow-definition-without-version-rotation.md) | Reapply a repository definition without rotating the workflow version | automated |
| [cli-reserve-fixed-workflow-id-for-admin](cli-reserve-fixed-workflow-id-for-admin.md) | Reserve operator-chosen workflow UUIDs for administrators | automated |
| [cli-result-download-list-distinguishes-uploaded-input](cli-result-download-list-distinguishes-uploaded-input.md) | Distinguish the generated workflow result file from the uploaded input attachment through the CLI | automated |
| [cli-retain-last-complete-local-copy-during-interrupted-download](cli-retain-last-complete-local-copy-during-interrupted-download.md) | Preserve the last complete local export when refreshing it over an interrupted connection | automated |
| [cli-retire-active-profile-and-continue-in-surviving-workspace](cli-retire-active-profile-and-continue-in-surviving-workspace.md) | Aktives CLI-Profil entfernen und mit dem verbleibenden Workspace weiterarbeiten | automated |
| [cli-retire-saved-engine-profile](cli-retire-saved-engine-profile.md) | Gespeichertes CLI-Profil gezielt entfernen | automated |
| [cli-revoke-one-key-during-continuous-calls](cli-revoke-one-key-during-continuous-calls.md) | Revoke one credential used by a connected polling caller | automated |
| [cli-route-one-read-to-another-engine](cli-route-one-read-to-another-engine.md) | Route a single health read to another engine | automated |
| [cli-run-saved-workflow-with-local-document-input](cli-run-saved-workflow-with-local-document-input.md) | Deliver a local document as a named saved-workflow input | automated |
| [cli-runtime-log-window-recovers-after-limit-overflow](cli-runtime-log-window-recovers-after-limit-overflow.md) | Recover a retained runtime log read after an over-limit request | automated |
| [cli-share-existing-file-with-second-owner](cli-share-existing-file-with-second-owner.md) | Share one stored document with a second owning resource | automated |
| [cli-support-consume-documented-ndjson-logs](cli-support-consume-documented-ndjson-logs.md) | CLI-Logs als NDJSON verarbeiten | automated |
| [cli-support-correlate-auth-incident-trace](cli-support-correlate-auth-incident-trace.md) | Abgewiesenen Authentifizierungsversuch im Log korrelieren | automated |
| [cli-support-distinguish-invalid-key-from-engine-outage](cli-support-distinguish-invalid-key-from-engine-outage.md) | Ungültigen CLI-Schlüssel von Engine-Ausfall unterscheiden | automated |
| [cli-support-follow-doctor-per-section-json-hint](cli-support-follow-doctor-per-section-json-hint.md) | Empfohlenen Doctor-Befehl für Abschnittsdetails nutzen | automated |
| [cli-support-repair-setup-and-confirm-new-diagnosis](cli-support-repair-setup-and-confirm-new-diagnosis.md) | Setup-Blocker beheben und Diagnose neu verifizieren | automated |
| [cli-switch-active-profile-route-colliding-workflow](cli-switch-active-profile-route-colliding-workflow.md) | Aktives CLI-Profil bei gleichen Workflow-Namen sicher wechseln | automated |
| [cli-vault-attach-documented-comma-separated-headers](cli-vault-attach-documented-comma-separated-headers.md) | Configure two separate named credential headers with the documented comma format | spec only |
| [cli-vault-reveal-requires-confirmation-and-audits](cli-vault-reveal-requires-confirmation-and-audits.md) | Reveal a Vault value only after confirmation and audit that reveal | automated |
| [cli-workflow-result-prefers-declared-markdown-over-fallback](cli-workflow-result-prefers-declared-markdown-over-fallback.md) | Store the declared Markdown result when a fallback field is also present | automated |
| [connector-cli-maintain-saved-metadata](connector-cli-maintain-saved-metadata.md) | Maintain connector metadata through the CLI | automated |
| [cross-cli-connector-delete-preserves-similarly-named-sibling](cross-cli-connector-delete-preserves-similarly-named-sibling.md) | Remove the selected connector by ID and retain a similarly named sibling | automated |
| [cross-cli-connector-disable-enable-keeps-configuration](cross-cli-connector-disable-enable-keeps-configuration.md) | Pause and resume one connector without replacing its saved configuration | automated |
| [cross-cli-connector-inspect-alias-reopens-id-and-description](cross-cli-connector-inspect-alias-reopens-id-and-description.md) | Compare terminal get and inspect against a persisted localized connector | automated |
| [cross-cli-connector-list-category-and-driver-intersection](cross-cli-connector-list-category-and-driver-intersection.md) | Select one driver inside a catalog block using independent HTTP inventory | automated |
| [cross-cli-connector-list-flat-keeps-membership](cross-cli-connector-list-flat-keeps-membership.md) | Switch from grouped to flat presentation without dropping connectors | automated |
| [cross-cli-connector-list-limit-discloses-exact-http-total](cross-cli-connector-list-limit-discloses-exact-http-total.md) | Show the number of omitted connectors when limiting terminal rows | automated |
| [cross-cli-file-cursor-reopens-http-page](cross-cli-file-cursor-reopens-http-page.md) | Use a continuation created over HTTP in the signed CLI | automated |
| [cross-cli-file-patch-saves-metadata-without-replacing-content](cross-cli-file-patch-saves-metadata-without-replacing-content.md) | Update two catalog fields in one CLI command while retaining downloaded bytes | automated |
| [cross-cli-file-restore-publishes-historical-bytes-with-provenance](cross-cli-file-restore-publishes-historical-bytes-with-provenance.md) | Restore a previous revision with the CLI and read its provenance and bytes over HTTP | automated |
| [cross-cli-file-upload-streams-above-inline-threshold](cross-cli-file-upload-streams-above-inline-threshold.md) | Upload a file just above the inline threshold with the signed CLI and verify the whole payload over HTTP | automated |
| [cross-cli-file-versions-text-reports-current-http-version](cross-cli-file-versions-text-reports-current-http-version.md) | Identify the current version in CLI text after an independent HTTP replacement | automated |
| [cross-cli-file-linked-list-excludes-unrelated-files](cross-cli-file-linked-list-excludes-unrelated-files.md) | Filter the file list by linked source | automated |
| [cross-cli-knowledge-import-keeps-workflow-binding](cross-cli-knowledge-import-keeps-workflow-binding.md) | Reopen a workflow-scoped import and verify the selected workflow reference. | automated |
| [cross-cli-knowledge-import-merges-frontmatter-and-command-tags](cross-cli-knowledge-import-merges-frontmatter-and-command-tags.md) | Verify frontmatter tags and CLI-supplied tags merge into the same saved source. | automated |
| [cross-cli-knowledge-import-skips-sidecar-files](cross-cli-knowledge-import-skips-sidecar-files.md) | Import only the Markdown content and verify a colocated text sidecar is not ingested. | automated |
| [cross-cli-knowledge-import-uses-localized-root-heading](cross-cli-knowledge-import-uses-localized-root-heading.md) | Import a directory without a display name and compare its localized root heading to persisted HTTP metadata. | automated |
| [cross-cli-knowledge-list-limit-matches-http-inventory](cross-cli-knowledge-list-limit-matches-http-inventory.md) | Read a bounded CLI list and reconcile the selected results with an independent HTTP catalog. | automated |
| [cross-cli-knowledge-review-deadline-roundtrips-offset-and-clears](cross-cli-knowledge-review-deadline-roundtrips-offset-and-clears.md) | Set a knowledge review deadline with a fractional offset and clear it without replacing the source. | automated |
| [cross-cli-schedule-create-paused-retains-unicode-input](cross-cli-schedule-create-paused-retains-unicode-input.md) | Create a paused schedule with structured Unicode input in the CLI and verify the saved fields over HTTP. | automated |
| [cross-cli-schedule-default-zone-is-utc-despite-client-timezone](cross-cli-schedule-default-zone-is-utc-despite-client-timezone.md) | Create a CLI schedule without a timezone from a process in a different zone and verify the documented UTC default. | automated |
| [cross-cli-schedule-empty-json-input-clears-stored-payload](cross-cli-schedule-empty-json-input-clears-stored-payload.md) | Pass an explicit empty JSON object to the schedule update command and independently read back a cleared input. | automated |
| [cross-cli-schedule-explicit-environment-update-keeps-input-and-cadence](cross-cli-schedule-explicit-environment-update-keeps-input-and-cadence.md) | Change only a schedule environment through the CLI and re-read its unchanged cadence, pause marker and input over HTTP. | automated |
| [cross-cli-schedule-resume-clears-pause-without-replacing-identity](cross-cli-schedule-resume-clears-pause-without-replacing-identity.md) | Resume a paused schedule from the CLI and independently verify that its identifier and configuration are unchanged. | automated |
| [cross-cli-schedule-text-filter-reports-singular-and-excludes-sibling](cross-cli-schedule-text-filter-reports-singular-and-excludes-sibling.md) | Use the CLI text workflow filter and check that it reports one selected schedule rather than the unfiltered total. | automated |
| [cross-cli-skill-activate-draft-preserves-content-identity](cross-cli-skill-activate-draft-preserves-content-identity.md) | Activate a draft through the CLI and reopen the same skill and content via HTTP. | automated |
| [cross-cli-skill-concurrent-cli-and-http-edits-preserve-disjoint-fields](cross-cli-skill-concurrent-cli-and-http-edits-preserve-disjoint-fields.md) | Edit independent skill fields through CLI and HTTP at the same time and verify the saved combination. | automated |
| [cross-cli-skill-create-from-json-keeps-workflow-scope-and-guidance](cross-cli-skill-create-from-json-keeps-workflow-scope-and-guidance.md) | Create a scoped skill from a local JSON file with localized guidance and reopen it using HTTP. | automated |
| [cross-cli-skill-history-json-keeps-newest-first-audit-identities](cross-cli-skill-history-json-keeps-newest-first-audit-identities.md) | Reconcile individual audited revisions and their newest-first order between CLI and HTTP. | automated |
| [cross-cli-skill-list-json-respects-bounded-http-inventory](cross-cli-skill-list-json-respects-bounded-http-inventory.md) | Reconcile a bounded CLI skill list with independent HTTP inventory and a wider control. | automated |
| [cross-cli-skill-patch-title-flag-overrides-file-title-only](cross-cli-skill-patch-title-flag-overrides-file-title-only.md) | Combine a patch file with explicit title and verify precedence plus companion field retention. | automated |
| [cross-cli-skill-readback-archive-retains-identity-and-body](cross-cli-skill-readback-archive-retains-identity-and-body.md) | Archive an active skill from the CLI and reopen its stable ID and unchanged content through HTTP. | automated |
| [cross-cli-skill-readback-category-flag-overrides-file](cross-cli-skill-readback-category-flag-overrides-file.md) | Patch with a JSON file and a category flag, and compare the saved category with independent HTTP. | automated |
| [cross-cli-skill-readback-description-flag-overrides-file](cross-cli-skill-readback-description-flag-overrides-file.md) | Patch with a JSON file and an explicit description, then verify that unrelated file fields are kept. | automated |
| [cross-cli-skill-readback-examples-replacement-keeps-order](cross-cli-skill-readback-examples-replacement-keeps-order.md) | Replace an existing examples list through the CLI and verify exact order and untouched body through HTTP. | automated |
| [cross-cli-skill-readback-get-preserves-localized-guidance](cross-cli-skill-readback-get-preserves-localized-guidance.md) | Read an HTTP-created skill from the CLI and compare its localized content and stable ID. | automated |
| [cross-cli-skill-readback-restore-uses-audit-identity](cross-cli-skill-readback-restore-uses-audit-identity.md) | Restore an earlier audited skill through the CLI and independently reopen the restored content. | automated |
| [cross-file-cli-default-dedup-reuses-byte-identical-content](cross-file-cli-default-dedup-reuses-byte-identical-content.md) | Upload identical bytes from different local filenames and verify the documented default checksum reuse. | automated |
| [cross-file-cli-json-get-preserves-localized-http-metadata](cross-file-cli-json-get-preserves-localized-http-metadata.md) | Edit localized file metadata over HTTP and reopen the exact filename, description and category in CLI JSON. | automated |
| [cross-file-cli-mime-override-reopens-on-http](cross-file-cli-mime-override-reopens-on-http.md) | Upload a neutral file extension with an explicit MIME type and verify persisted HTTP metadata. | automated |
| [cross-file-cli-missing-download-keeps-stdout-clean-and-recovers](cross-file-cli-missing-download-keeps-stdout-clean-and-recovers.md) | Request a missing file on stdout, observe the HTTP refusal and retry a valid file without contaminating the binary stream. | automated |
| [cross-file-cli-scanner-verdict-report-matches-http](cross-file-cli-scanner-verdict-report-matches-http.md) | Read the scanner verdict breakdown in CLI text and independently reconcile its counters with HTTP. | automated |
| [cross-file-cli-stdout-stream-preserves-binary-bytes](cross-file-cli-stdout-stream-preserves-binary-bytes.md) | Pipe the signed CLI download to stdout and compare the raw bytes with an independent HTTP download. | automated |
| [cross-notification-cli-channel-keeps-minimum-positive-rate](cross-notification-cli-channel-keeps-minimum-positive-rate.md) | Set the minimum positive rate via CLI and reopen the exact persisted channel. | automated |
| [cross-notification-cli-channel-omissions-use-engine-defaults](cross-notification-cli-channel-omissions-use-engine-defaults.md) | Reconcile the CLI create omissions with persisted severity and rate defaults. | automated |
| [cross-notification-cli-channel-patch-preserves-siblings](cross-notification-cli-channel-patch-preserves-siblings.md) | Change a single channel property while preserving unaffected fields and the sibling channel. | automated |
| [cross-notification-cli-rule-default-name-keeps-event-list](cross-notification-cli-rule-default-name-keeps-event-list.md) | Verify the default rule name mirrors a comma-separated event list. | automated |
| [cross-notification-cli-rule-deletion-keeps-sibling-for-same-destination](cross-notification-cli-rule-deletion-keeps-sibling-for-same-destination.md) | Delete one of two rules targeting the same destination without removing the sibling or channel. | automated |
| [cross-notification-cli-rule-name-edit-keeps-routing](cross-notification-cli-rule-name-edit-keeps-routing.md) | Rename a rule with Unicode text while preserving routing metadata. | automated |
| [engine-installer-linux-pin-matches-signed-cli-version](engine-installer-linux-pin-matches-signed-cli-version.md) | Use the served Linux installer to discover the version of the independently signed CLI. | automated |
| [engine-operator-complete-restart-required-setting](engine-operator-complete-restart-required-setting.md) | Neustartpflichtige Einstellung übernehmen | automated |
| [engine-operator-hot-setting-converges-and-persists](engine-operator-hot-setting-converges-and-persists.md) | Wirksame Engine-Einstellung ohne Neustart ändern | automated |
| [engine-operator-retain-isolated-workspace-overlay](engine-operator-retain-isolated-workspace-overlay.md) | Workspace-Einstellung getrennt von Engine-Vorgabe speichern | automated |
| [execution-draft-run-leaves-saved-workflow-inventory-untouched](execution-draft-run-leaves-saved-workflow-inventory-untouched.md) | Run an inline draft from the CLI without committing it to the saved workflow catalog. | automated |
| [execution-history-preserves-original-start-channel](execution-history-preserves-original-start-channel.md) | Find CLI and direct HTTP runs by recorded launch channel in the same workflow history. | automated |
| [execution-history-search-reopens-run-after-workflow-display-rename](execution-history-search-reopens-run-after-workflow-display-rename.md) | Find a historical run under its workflow’s renamed display name without changing its execution ID. | automated |
| [execution-idempotent-replay-crosses-cli-and-http](execution-idempotent-replay-crosses-cli-and-http.md) | Replay a call first sent through HTTP from the CLI without creating another execution. | automated |
| [execution-stats-groups-start-channels-without-double-counting](execution-stats-groups-start-channels-without-double-counting.md) | Reconcile a grouped channel report with independently read executions from both channels. | automated |
| [file-disjoint-metadata-edits-survive-cross-surface-concurrency](file-disjoint-metadata-edits-survive-cross-surface-concurrency.md) | Preserve disjoint filename and description edits across overlapping requests | spec only |
| [files-deleted-content-inaccessible](files-deleted-content-inaccessible.md) | Retire an unlinked file so it is no longer downloadable | automated |
| [files-duplicate-display-name](files-duplicate-display-name.md) | Keep two different documents that have the same display name | automated |
| [files-rename-preserves-content](files-rename-preserves-content.md) | Rename a file without changing its identity or content | automated |
| [files-unconfirmed-non-tty-delete](files-unconfirmed-non-tty-delete.md) | Keep a file when deletion is unconfirmed | automated |
| [files-upload-and-retrieve-exact-content](files-upload-and-retrieve-exact-content.md) | Store a document and retrieve its exact content | automated |
| [filing-reader-cancel-stale-download-and-reopen-fresh-revision](filing-reader-cancel-stale-download-and-reopen-fresh-revision.md) | Abort an in-flight synthetic SEC filing conversion from the signed CLI, rerun the same recipe, and reopen only the fresh filing revision. | automated |
| [http-execution-stats-duration-reconciles-run-timestamps](http-execution-stats-duration-reconciles-run-timestamps.md) | Reconcile reported execution duration totals and extrema with persisted run timestamps. | automated |
| [http-execution-stats-group-counts-match-signed-cli-runs](http-execution-stats-group-counts-match-signed-cli-runs.md) | Reconcile grouped workflow run counts against individual signed CLI receipts. | automated |
| [http-execution-stats-local-day-shifts-bucket-not-count](http-execution-stats-local-day-shifts-bucket-not-count.md) | Compare local calendar days in execution statistics | automated |
| [http-execution-stats-isolate-known-runs-by-window](http-execution-stats-isolate-known-runs-by-window.md) | Exclude actual executions outside either edge of a selected report window. | automated |
| [http-execution-stats-local-calendar-date-crosses-utc-midnight](http-execution-stats-local-calendar-date-crosses-utc-midnight.md) | Place a run under its correct local calendar date when that date differs from UTC. | automated |
| [http-execution-stats-status-selector-reconciles-terminal-runs](http-execution-stats-status-selector-reconciles-terminal-runs.md) | Isolate a terminal outcome in execution statistics without counting runs with the opposite outcome. | automated |
| [intake-cli-collected-list-drops-discarded-item](intake-cli-collected-list-drops-discarded-item.md) | After an item is discarded, show only still-collected items in the signed CLI and verify the discarded item independently. | automated |
| [intake-cli-default-selects-personal-category](intake-cli-default-selects-personal-category.md) | Persönliches Intake-Projekt im Terminal ohne Filter öffnen | spec only |
| [intake-cli-move-preserves-original-item](intake-cli-move-preserves-original-item.md) | Einen Intake-Eintrag unter Beibehaltung des Originals umsortieren | spec only |
| [integration-google-chat-retry-request-id-keeps-one-message](integration-google-chat-retry-request-id-keeps-one-message.md) | Retry a Google Chat send using the same provider request ID | spec only |
| [integration-google-chat-strict-reply-fails-without-new-thread](integration-google-chat-strict-reply-fails-without-new-thread.md) | Refuse a strict Google Chat reply to a missing thread without opening another thread | spec only |
| [integration-outbound-delete-ends-delivery-keeps-sibling](integration-outbound-delete-ends-delivery-keeps-sibling.md) | Stop one outbound subscription while keeping its sibling active | spec only |
| [integration-outbound-overlap-signing-key-rotation](integration-outbound-overlap-signing-key-rotation.md) | Rotate the outbound signing key without breaking receiver verification | spec only |
| [integration-outbound-page-newest-deliveries-without-gaps](integration-outbound-page-newest-deliveries-without-gaps.md) | Page subscription deliveries newest first without gaps | spec only |
| [integration-outbound-pause-and-resume-without-backfill](integration-outbound-pause-and-resume-without-backfill.md) | Pause and resume established outbound delivery without backfill | spec only |
| [maintainer-route-future-events-after-active-subscription-retarget](maintainer-route-future-events-after-active-subscription-retarget.md) | Künftige Ereignisse einer aktiven Subscription an ein neues Ziel leiten | spec only |
| [member-manage-notification-inbox](member-manage-notification-inbox.md) | Benachrichtigungen pausieren und den Posteingang bearbeiten | spec only |
| [member-notification-cli-machine-readable](member-notification-cli-machine-readable.md) | Posteingang maschinenlesbar abrufen und quittieren | automated |
| [on-call-replay-selected-failed-outbound-delivery](on-call-replay-selected-failed-outbound-delivery.md) | Eine fehlgeschlagene ausgehende Zustellung gezielt wiederholen | spec only |
| [operator-doctor-identifies-database-behind-live-engine-as-not-ready](operator-doctor-identifies-database-behind-live-engine-as-not-ready.md) | Diagnose the database while the Engine remains live | spec only |
| [operator-keeps-pending-settings-when-unsupervised-restart-is-refused](operator-keeps-pending-settings-when-unsupervised-restart-is-refused.md) | Keep the pending settings after an unsupervised restart is refused | spec only |
| [operator-live-log-follows-explicit-start-time](operator-live-log-follows-explicit-start-time.md) | Honor the explicit start time when following diagnostics | spec only |
| [operator-maintenance-stop-finishes-gracefully-and-reopens-result](operator-maintenance-stop-finishes-gracefully-and-reopens-result.md) | Stop the Engine gracefully and reopen the original file | spec only |
| [operator-persist-upload-in-configured-filesystem-root](operator-persist-upload-in-configured-filesystem-root.md) | Reopen an uploaded file stored under the configured filesystem root | spec only |
| [operator-recover-startup-from-missing-storage-parent](operator-recover-startup-from-missing-storage-parent.md) | Correct a missing storage parent after preflight refusal | spec only |
| [operator-refuse-activation-of-superseded-runtime-candidate](operator-refuse-activation-of-superseded-runtime-candidate.md) | Refuse activation of an obsolete candidate and activate the newest | spec only |
| [operator-reject-invalid-runtime-batch-without-partial-write](operator-reject-invalid-runtime-batch-without-partial-write.md) | Operator rejects a mixed invalid config batch without a partial write | spec only |
| [operator-reject-live-storage-root-change-without-moving-objects](operator-reject-live-storage-root-change-without-moving-objects.md) | Keep the active storage binding after a rejected live edit | spec only |
| [operator-reopen-in-flight-workflow-effect-after-supervised-restart](operator-reopen-in-flight-workflow-effect-after-supervised-restart.md) | Reopen the same workflow effect after a supervised restart accepted during an active step | spec only |
| [operator-reopens-error-diagnostics-with-equivalent-offset-time](operator-reopens-error-diagnostics-with-equivalent-offset-time.md) | Reopen error diagnostics using an equivalent numeric-offset cutoff | spec only |
| [operator-retry-concurrent-runtime-revision-without-lost-changes](operator-retry-concurrent-runtime-revision-without-lost-changes.md) | Retry a stale concurrent settings change without losing either edit | spec only |
| [operator-stop-engine-with-live-log-tail-open](operator-stop-engine-with-live-log-tail-open.md) | Stop the Engine with an active diagnostic follower | spec only |
| [operators-concurrent-restart-requests-produce-a-single-boot](operators-concurrent-restart-requests-produce-a-single-boot.md) | Reject an overlapping restart and wait for the accepted boot to apply the saved setting | spec only |
| [package-cli-export-bytes-match-stored-http-archive](package-cli-export-bytes-match-stored-http-archive.md) | Reconcile CLI-written archive bytes, stored HTTP bytes and SHA-256. | spec only |
| [persona-schedule-planner](persona-schedule-planner.md) | Pause and resume an existing development schedule | automated |
| [recipe-sendgrid-deliver-one-transactional-email](recipe-sendgrid-deliver-one-transactional-email.md) | Transaktionale E-Mail an ausgewählten Empfänger senden | spec only |
| [recipe-slack-post-digest-to-selected-room](recipe-slack-post-digest-to-selected-room.md) | Digest in ausgewählten Slack-Raum senden | spec only |
| [recipe-slack-react-without-altering-message](recipe-slack-react-without-altering-message.md) | Bestehende Slack-Nachricht mit Reaktion bestätigen | spec only |
| [recipe-slack-revise-same-announcement](recipe-slack-revise-same-announcement.md) | Slack-Ankündigung am selben Beitrag aktualisieren | spec only |
| [reject-and-repair-workflow-file](reject-and-repair-workflow-file.md) | Recover from an invalid workflow file update while retaining the last saved version | spec only |
| [run-markdown-missing-declared-field-does-not-fall-back](run-markdown-missing-declared-field-does-not-fall-back.md) | Do not substitute the name-based field when an optional explicitly marked field is absent. | spec only |
| [run-markdown-nested-field-is-not-promoted](run-markdown-nested-field-is-not-promoted.md) | Exclude nested Markdown declarations and nested fallback names from the run report. | spec only |
| [run-markdown-numeric-fallback-is-not-coerced](run-markdown-numeric-fallback-is-not-coerced.md) | Do not coerce a numeric fallback field into a human-readable report. | spec only |
| [run-markdown-plain-root-output-is-not-a-report](run-markdown-plain-root-output-is-not-a-report.md) | Keep an unmarked root string available as output but out of the Markdown result. | spec only |
| [run-markdown-preserves-layout-and-unicode-bytes](run-markdown-preserves-layout-and-unicode-bytes.md) | Preserve the exact Unicode and line breaks of a short Markdown report across reads. | spec only |
| [run-markdown-remains-after-workflow-output-edit](run-markdown-remains-after-workflow-output-edit.md) | Reopen the original saved report after editing the workflow output. | spec only |
| [run-markdown-root-schema-publishes-string](run-markdown-root-schema-publishes-string.md) | Publish the whole output as a Markdown report using a root media-type declaration. | spec only |
| [solution-ga4-daily-gmail-digest-approve-installed](solution-ga4-daily-gmail-digest-approve-installed.md) | Installierten GA4-Tagesdigest zur geplanten Zustellung freigeben | spec only |
| [usage-reconcile-dst-local-days-in-terminal-and-http](usage-reconcile-dst-local-days-in-terminal-and-http.md) | Reconcile local-day Usage across the New York clock change | spec only |
| [usage-reconcile-result-filtered-cost-through-cli](usage-reconcile-result-filtered-cost-through-cli.md) | Reconcile the cost of provider errors across Usage queries | spec only |
| [usage-recover-cost-report-after-third-grouping-dimension](usage-recover-cost-report-after-third-grouping-dimension.md) | Restore a cost report after hitting the grouping limit | spec only |
| [usage-reopen-non-usd-override-cost-in-fresh-cli](usage-reopen-non-usd-override-cost-in-fresh-cli.md) | Reopen a EUR override report in a fresh CLI process | spec only |
| [usage-report-empty-window-as-complete-zero-series](usage-report-empty-window-as-complete-zero-series.md) | Read a full zero series for an empty Usage window | spec only |
| [vault-login-rotates-password-without-reentering-username](vault-login-rotates-password-without-reentering-username.md) | Rotate a login password without reentering its existing username | spec only |
| [vault-refuses-invalid-handle-and-keeps-inventory](vault-refuses-invalid-handle-and-keeps-inventory.md) | Correct a dotted handle without leaving a rejected Vault entry | spec only |
| [workflow-authority-preview-suggests-finite-approval-limits](workflow-authority-preview-suggests-finite-approval-limits.md) | Provide finite default limits during the read-only effect review. | spec only |
| [workflow-declared-input-contract-overrides-inference](workflow-declared-input-contract-overrides-inference.md) | Discover author-declared fields even when the step would infer a different set. | spec only |
| [workflow-discover-no-input-as-explicit-none](workflow-discover-no-input-as-explicit-none.md) | Distinguish a workflow needing no input from one with inferred fields. | spec only |
| [workflow-file-transfer](workflow-file-transfer.md) | Bring a workflow definition into a second workspace and verify it has its own version and authority state | spec only |
| [workflow-input-union-selects-the-matching-branch](workflow-input-union-selects-the-matching-branch.md) | Enforce mutually exclusive input alternatives and keep the declared accepted branch intact. | spec only |
| [workflow-nested-extra-field-does-not-create-a-run](workflow-nested-extra-field-does-not-create-a-run.md) | Enforce closed nested object shape and reject an extra field before a run is recorded. | spec only |
| [workflow-optional-object-distinguishes-omission-from-null](workflow-optional-object-distinguishes-omission-from-null.md) | Allow omitted optional-object input but reject explicit null for an object contract. | spec only |
| [workflow-readiness-names-dynamic-step-and-repair](workflow-readiness-names-dynamic-step-and-repair.md) | Identify the non-reviewable step and its repair guidance on save. | spec only |
| [workflow-readiness-recovers-after-repairing-definition](workflow-readiness-recovers-after-repairing-definition.md) | Save an eligible revision after fixing an ineligible definition and tie the verdict to the new version. | spec only |
| [workflow-required-omission-does-not-create-a-run](workflow-required-omission-does-not-create-a-run.md) | Refuse omitted required input before a run is recorded and recover by providing it. | spec only |
| [workspace-overlay-retry-after-pending-engine-restart](workspace-overlay-retry-after-pending-engine-restart.md) | Retry a workspace overlay after a pending engine restart | spec only |
