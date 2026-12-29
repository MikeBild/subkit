# Cockpit journeys

683 journeys, 327 automated. Generated from `qa/journeys/catalog.json`.

| Journey | Goal | Status |
|---|---|---|
| [agent-briefing-two-repositories-retain-independent-domain-scope](agent-briefing-two-repositories-retain-independent-domain-scope.md) | Read confirmed knowledge in the matching repository briefing and extend its domains | automated |
| [airtable-inventory-delete-only-obsolete-record](airtable-inventory-delete-only-obsolete-record.md) | Nur den ausgemusterten Airtable-Artikel löschen | automated |
| [airtable-inventory-find-all-reorder-pages](airtable-inventory-find-all-reorder-pages.md) | Alle nachzubestellenden Artikel über mehrere Seiten finden | automated |
| [airtable-inventory-select-destination-and-create](airtable-inventory-select-destination-and-create.md) | Bestandsartikel in der richtigen Airtable-Tabelle anlegen | automated |
| [airtable-inventory-update-quantity-preserve-fields](airtable-inventory-update-quantity-preserve-fields.md) | Bestandsmenge ändern und übrige Artikelwerte erhalten | automated |
| [airtable-inventory-use-unchanged-published-recipes](airtable-inventory-use-unchanged-published-recipes.md) | Veröffentlichte Airtable-Rezepte unverändert mit aktivem Connector verwenden | automated |
| [anonymous-feedback-retry-after-lost-acceptance](anonymous-feedback-retry-after-lost-acceptance.md) | Keep an anonymous report exactly once after a lost acceptance | automated |
| [api-caller-sees-product-health-turn-false-when-authority-is-consumed](api-caller-sees-product-health-turn-false-when-authority-is-consumed.md) | Observe product health when a live authority runs out | automated |
| [app-operator-inspects-separate-deployments](app-operator-inspects-separate-deployments.md) | Attribute two app deployments unambiguously before a change | automated |
| [app-operator-restores-target-deployment-with-preview-continuity](app-operator-restores-target-deployment-with-preview-continuity.md) | Roll back one target deployment and keep the parallel preview available | automated |
| [approval-delegate-existing-choice-gains-eligibility-after-role-change](approval-delegate-existing-choice-gains-eligibility-after-role-change.md) | Use a saved delegate after an authorized role change | automated |
| [approval-owner-invite-and-activate-new-delegate](approval-owner-invite-and-activate-new-delegate.md) | A newly invited approval delegate takes over the open decision | automated |
| [approval-policy-audit-source-omitted](approval-policy-audit-source-omitted.md) | Herkunft eines Richtlinienwechsels im Audit unterscheiden | automated |
| [asana-assign-selected-task-to-correct-identity](asana-assign-selected-task-to-correct-identity.md) | Ausgewählte Aufgabe der richtigen gleichnamigen Person zuweisen | automated |
| [asana-collaborator-updates-comments-and-completes](asana-collaborator-updates-comments-and-completes.md) | Übergebene Aufgabe kommentieren und abschließen | automated |
| [asana-select-workspace-project-and-task](asana-select-workspace-project-and-task.md) | Richtige Asana-Aufgabe unter gleich benannten Projekten öffnen | automated |
| [audit-investigate-failed-prod-run-and-reopen-actor-export](audit-investigate-failed-prod-run-and-reopen-actor-export.md) | Fehlgeschlagenen Produktionslauf untersuchen und Start-Audit exportieren | automated |
| [auditor-reopen-filtered-event-across-timezones](auditor-reopen-filtered-event-across-timezones.md) | Find a filtered audit event again through its link | automated |
| [branding-customize-visible-theme-logos](branding-customize-visible-theme-logos.md) | Untertitel, Palette und Theme-Logos veröffentlichen | automated |
| [branding-discard-unpublished-unicode-preview](branding-discard-unpublished-unicode-preview.md) | Preview and abandon an unpublished Unicode subtitle | automated |
| [branding-keeps-signed-out-login-at-product-default](branding-keeps-signed-out-login-at-product-default.md) | Keep the signed-out login at the product appearance | known failing |
| [branding-preserve-accessible-attribution-after-customization](branding-preserve-accessible-attribution-after-customization.md) | Retain accessible SubKit attribution after customization | known failing |
| [branding-reset-restores-defaults-and-can-reapply](branding-reset-restores-defaults-and-can-reapply.md) | Branding zurücksetzen und erneut anwenden | automated |
| [branding-single-logo-remains-visible-across-themes](branding-single-logo-remains-visible-across-themes.md) | Ein einzelnes Workspace-Logo mit den dokumentierten CLI-Befehlen für beide Themes abrufen | spec only |
| [branding-stale-editor-protects-newer-revision](branding-stale-editor-protects-newer-revision.md) | Neuere Branding-Änderung bei veraltetem Editor schützen | automated |
| [branding-wordmark-name-visible](branding-wordmark-name-visible.md) | See the workspace name as the wordmark in light and dark mode | automated |
| [browserless-coordinator-suppresses-digest-for-missing-feed-and-recovers](browserless-coordinator-suppresses-digest-for-missing-feed-and-recovers.md) | Suppress delivery when the selected feed is missing and send exactly one digest after the feed is restored. | spec only |
| [browserless-shift-coordinator-receives-one-digest-after-delayed-render](browserless-shift-coordinator-receives-one-digest-after-delayed-render.md) | Read two matching delayed shift rows with normalized times and deliver one digest to the intended receiver. | spec only |
| [chat-branch-from-earlier-turn-preserves-original-and-file](chat-branch-from-earlier-turn-preserves-original-and-file.md) | Früheres Gespräch mit Anhang abzweigen und Original erhalten | automated |
| [chat-composer-capacity-recovery-preserves-queue](chat-composer-capacity-recovery-preserves-queue.md) | Use a full file queue again after removing an entry | known failing |
| [chat-composer-claim-only-selected-files](chat-composer-claim-only-selected-files.md) | Take only the wanted files into the conversation | automated |
| [chat-composer-discover-staged-file-on-focus](chat-composer-discover-staged-file-on-focus.md) | See a newly staged file when the chat gets the focus again | automated |
| [chat-composer-keeps-private-handoff-with-its-owner](chat-composer-keeps-private-handoff-with-its-owner.md) | Keep a waiting chat attachment private and claim it yourself | automated |
| [chat-composer-reject-stale-selection-atomically](chat-composer-reject-stale-selection-atomically.md) | Refuse an outdated selection completely and correct it | automated |
| [chat-composer-rejects-oversized-attachment-without-creating-file](chat-composer-rejects-oversized-attachment-without-creating-file.md) | Refuse an oversized chat attachment without a partial effect | automated |
| [chat-composer-remove-one-pending-entry-without-deleting-original](chat-composer-remove-one-pending-entry-without-deleting-original.md) | Nur ausgewählte bereitgestellte Datei entfernen | spec only |
| [chat-composer-restage-renews-without-duplicate](chat-composer-restage-renews-without-duplicate.md) | Wieder bereitgestellte Datei ohne Duplikat verlängern | spec only |
| [chat-first-draft-saved-automatically-before-final-run](chat-first-draft-saved-automatically-before-final-run.md) | Get the workflow draft saved automatically while nothing turns on or runs before the final-run card | spec only |
| [chat-web-watcher-tesla-financing-scheduled-in-three-turns](chat-web-watcher-tesla-financing-scheduled-in-three-turns.md) | Turn a daily Tesla 0% financing question into a saved, scheduled watcher without supplying contracts | spec only |
| [chat-web-watcher-hymer-listings-scheduled-in-three-turns](chat-web-watcher-hymer-listings-scheduled-in-three-turns.md) | Turn a daily used Hymer ML-T listing search near Berlin into a saved, scheduled watcher that mails each new hit once | spec only |
| [chat-mcp-declines-task-save-and-retries-with-new-approval](chat-mcp-declines-task-save-and-retries-with-new-approval.md) | Speichern einer Assistenten-Aufgabe ablehnen und nur nach neuer Freigabe zulassen | spec only |
| [chat-member-decline-or-allow-one-held-note](chat-member-decline-or-allow-one-held-note.md) | Einmalig über einen Schreibvorgang im Chat entscheiden | automated |
| [chat-member-delete-selected-conversation-preserving-sibling](chat-member-delete-selected-conversation-preserving-sibling.md) | Ausgewählten Chat dauerhaft löschen und den ähnlich benannten Chat behalten | spec only |
| [chat-member-find-own-thread-among-identical-peer-titles](chat-member-find-own-thread-among-identical-peer-titles.md) | Eigenen Chat unter gleichnamigen Gesprächen wiederfinden | spec only |
| [chat-member-finds-task-run-only-via-task](chat-member-finds-task-run-only-via-task.md) | Die Laufunterhaltung zur Aufgabe öffnen und aus dem normalen Chatverlauf heraushalten | spec only |
| [chat-member-keeps-oversized-existing-file-out-of-conversation](chat-member-keeps-oversized-existing-file-out-of-conversation.md) | Eine bereits gespeicherte Datei über dem Chatlimit vom Gespräch fernhalten | spec only |
| [chat-member-recurring-shift-update-uses-saved-rule](chat-member-recurring-shift-update-uses-saved-rule.md) | Freigegebenes Schichtupdate regelmäßig ohne erneute Frage schreiben | spec only |
| [chat-member-renew-personal-rule-and-verify-expiry](chat-member-renew-personal-rule-and-verify-expiry.md) | Eigene Regel in Cockpit verlängern | spec only |
| [chat-member-save-reopen-and-revoke-personal-note-rule](chat-member-save-reopen-and-revoke-personal-note-rule.md) | Persönliche Chat-Regel speichern, erneut öffnen und widerrufen | automated |
| [cli-align-installed-version-to-older-engine](cli-align-installed-version-to-older-engine.md) | Installierte CLI gezielt an eine ältere Engine-Version angleichen | automated |
| [cli-clipper-install-update-preserves-and-selects-profile-destination](cli-clipper-install-update-preserves-and-selects-profile-destination.md) | Beim Clipper-Update Ziel bewahren und neue Installationen gezielt konfigurieren | spec only |
| [cli-refuse-restore-of-current-file-version](cli-refuse-restore-of-current-file-version.md) | Refuse to restore current file content without appending history | spec only |
| [cli-restore-retained-release-after-update](cli-restore-retained-release-after-update.md) | Vorige CLI-Version nach einem Update wiederherstellen | automated |
| [cli-stale-branding-logo-revision-preserves-local-copy](cli-stale-branding-logo-revision-preserves-local-copy.md) | Keep the exported logo when an obsolete revision is refused | spec only |
| [cli-start-saved-slug-beyond-first-workflow-page](cli-start-saved-slug-beyond-first-workflow-page.md) | Start an approved workflow by slug beyond the first catalog page | spec only |
| [cli-submit-local-workbook-for-native-extraction](cli-submit-local-workbook-for-native-extraction.md) | Lokale Excel-Datei mit japanischem Namen über die CLI einreichen | automated |
| [cockpit-account-install-offers-platform-guidance](cockpit-account-install-offers-platform-guidance.md) | apps/engine/src/http/reference/cockpit-app.en.md:33-46. In a browser profile without an installation, Install SubKit opens installation guidance. | automated |
| [cockpit-account-docs-link-reflects-current-page](cockpit-account-docs-link-reflects-current-page.md) | Open Help and identify the current guide section | automated |
| [cockpit-account-release-notes-return-to-current-page](cockpit-account-release-notes-return-to-current-page.md) | apps/engine/src/http/reference/execution-identity-and-permission.en.md:52. Changes opens the release notes from the lower-left account menu. | automated |
| [cockpit-activate-and-reopen-setting](cockpit-activate-and-reopen-setting.md) | Save an assistant setting and verify that it persists after reload | spec only |
| [cockpit-appearance-updates-browser-theme-color](cockpit-appearance-updates-browser-theme-color.md) | apps/cockpit/src/lib/theme.ts:5-8,28-36. The theme applies matching browser theme-color metadata. | automated |
| [cockpit-auto-language-restores-browser-locale](cockpit-auto-language-restores-browser-locale.md) | apps/cockpit/src/lib/locale-store.ts:21-27,35-41,64-69. Choosing automatic language clears the override and uses the browser locale. | automated |
| [cockpit-auto-language-uses-first-supported-browser-language](cockpit-auto-language-uses-first-supported-browser-language.md) | apps/cockpit/src/lib/locale-store.ts:21-27,35-41. Automatic language skips unsupported entries and uses the first supported language. | automated |
| [cockpit-automatic-language-falls-back-for-unsupported-browser](cockpit-automatic-language-falls-back-for-unsupported-browser.md) | apps/cockpit/src/lib/locale-store.ts:21-41. Automatic language uses English when no supported browser language is available. | automated |
| [cockpit-blank-workspace-name-recover-in-place](cockpit-blank-workspace-name-recover-in-place.md) | apps/engine/src/api/workspace-schemas.ts:10-15 and apps/cockpit/src/features/settings/ui/settings-workspace.tsx:88-106. A blank name is rejected and a corrected value can be saved without leaving the form. | automated |
| [cockpit-branding-clean-workspace-omits-reset-action](cockpit-branding-clean-workspace-omits-reset-action.md) | apps/engine/src/http/reference/cockpit-branding.en.md:16-20 | spec only |
| [cockpit-branding-deprecated-name-does-not-replace-sidebar-workspace-name](cockpit-branding-deprecated-name-does-not-replace-sidebar-workspace-name.md) | apps/engine/src/http/reference/cockpit-branding.en.md:22-26. A legacy display name can be stored through HTTP but cannot replace the Cockpit sidebar workspace name. | spec only |
| [cockpit-branding-icon-minimum-square-size](cockpit-branding-icon-minimum-square-size.md) | Accept a 512px Cockpit app icon and preserve it when a 511px icon is refused | automated |
| [cockpit-branding-keyboard-selects-one-palette](cockpit-branding-keyboard-selects-one-palette.md) | apps/cockpit/src/features/settings/ui/branding-form.tsx:96-122 | spec only |
| [cockpit-branding-normalizes-wide-logo-and-drops-source-metadata](cockpit-branding-normalizes-wide-logo-and-drops-source-metadata.md) | Normalize a wide workspace logo and remove source metadata | automated |
| [cockpit-branding-palette-preserves-semantic-status-colors](cockpit-branding-palette-preserves-semantic-status-colors.md) | Change the Cockpit palette while preserving success and error colors | automated |
| [cockpit-branding-palette-save-preserves-subtitle](cockpit-branding-palette-save-preserves-subtitle.md) | apps/engine/src/http/reference/cockpit-branding.en.md:16-20,34-38. Saving a palette-only change retains the workspace subtitle after reload. | spec only |
| [cockpit-branding-preserves-logo-at-byte-size-limit](cockpit-branding-preserves-logo-at-byte-size-limit.md) | Preserve the logo at the 2 MiB file-size boundary | automated |
| [cockpit-branding-preview-shows-three-distinct-device-frames](cockpit-branding-preview-shows-three-distinct-device-frames.md) | apps/engine/src/http/reference/cockpit-branding.en.md:16-20 | spec only |
| [cockpit-branding-refuses-animated-webp-and-keeps-still-logo](cockpit-branding-refuses-animated-webp-and-keeps-still-logo.md) | Reject an animated WebP and keep the published still logo | automated |
| [cockpit-branding-clear-optional-subtitle-without-reset](cockpit-branding-clear-optional-subtitle-without-reset.md) | Clear the optional branding subtitle | automated |
| [cockpit-branding-subtitle-field-stops-at-160](cockpit-branding-subtitle-field-stops-at-160.md) | apps/cockpit/src/features/settings/ui/branding-form.tsx:52-68 | spec only |
| [cockpit-browser-language-survives-reload](cockpit-browser-language-survives-reload.md) | apps/engine/src/api/workspace-schemas.ts:23-27 | automated |
| [cockpit-catalog-disable-and-reenable-original](cockpit-catalog-disable-and-reenable-original.md) | Workflow aus dem aktiven Katalog nehmen und zurückholen | automated |
| [cockpit-catalog-disambiguate-by-description](cockpit-catalog-disambiguate-by-description.md) | Ähnliche Katalogtreffer über die Beschreibung unterscheiden | automated |
| [cockpit-catalog-rename-reindex-original](cockpit-catalog-rename-reindex-original.md) | Umbenannten Workflow erneut im Katalog finden | automated |
| [cockpit-compact-account-menu-language-is-directly-selectable](cockpit-compact-account-menu-language-is-directly-selectable.md) | apps/cockpit/src/app/shell.tsx:453-462,496-512. The mobile account menu exposes language choices directly. | automated |
| [cockpit-compact-appearance-choice-is-directly-selectable](cockpit-compact-appearance-choice-is-directly-selectable.md) | apps/cockpit/src/app/shell.tsx:463-470,521-545 | automated |
| [cockpit-connect-selected-oauth-connector-from-consent](cockpit-connect-selected-oauth-connector-from-consent.md) | Connect the selected OAuth connector and see it update in an open Cockpit list | automated |
| [cockpit-connector-restore-rejected-credential-on-approved-revision](cockpit-connector-restore-rejected-credential-on-approved-revision.md) | Abgewiesene Verbindungsanmeldung zurücksetzen und freigegebenen Workflow wiederherstellen | spec only |
| [cockpit-continue-completed-task-run-as-workflow-draft](cockpit-continue-completed-task-run-as-workflow-draft.md) | Abgeschlossenen Aufgabenlauf in einen bearbeitbaren Workflow-Auftrag übergeben | automated |
| [cockpit-create-and-find-task](cockpit-create-and-find-task.md) | Create a task and find the saved task | spec only |
| [cockpit-dark-theme-survives-reload](cockpit-dark-theme-survives-reload.md) | apps/cockpit/src/app/shell.tsx:463-470,529-548 and apps/cockpit/src/lib/theme.ts:18-42. Dark appearance stays active after reload. | automated |
| [cockpit-decline-selected-oauth-connector-signin](cockpit-decline-selected-oauth-connector-signin.md) | Decline provider consent and see which connector remains disconnected | automated |
| [cockpit-docs-first-workflow-link-reopens-article](cockpit-docs-first-workflow-link-reopens-article.md) | apps/engine/src/http/reference/intro.en.md:29-32. Readers can open Your first workflow from the documentation and revisit the same guide. | automated |
| [cockpit-docs-reset-recovers-empty-search](cockpit-docs-reset-recovers-empty-search.md) | apps/engine/src/http/reference/intro.en.md:29-32 and apps/cockpit/src/pages/docs.tsx:310-335. A documentation search with no matching guides can be reset to restore navigation. | automated |
| [cockpit-explicit-light-ignores-browser-dark-preference](cockpit-explicit-light-ignores-browser-dark-preference.md) | apps/cockpit/src/lib/theme-store.ts:21-25,31-51. Explicit light appearance overrides a dark browser preference. | automated |
| [cockpit-feedback-browser-composer-omits-desktop-screenshot](cockpit-feedback-browser-composer-omits-desktop-screenshot.md) | apps/engine/src/http/reference/send-feedback.en.md:59-65 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:243,330-349. The browser composer exposes file attachments without offering native Desktop screenshot capture. | automated |
| [cockpit-feedback-diagnostics-preview-does-not-toggle-consent](cockpit-feedback-diagnostics-preview-does-not-toggle-consent.md) | apps/engine/src/http/reference/send-feedback.en.md:25-26,35-44 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:359-383. Viewing diagnostics while opt-out is selected does not opt the user back in. | automated |
| [cockpit-feedback-form-follows-explicit-language](cockpit-feedback-form-follows-explicit-language.md) | apps/engine/src/http/routes/feedback.ts:132-134 and oauth/ui.ts:102-111,143-145. The feedback form renders with the explicit locale cookie. | automated |
| [cockpit-feedback-form-follows-explicit-theme](cockpit-feedback-form-follows-explicit-theme.md) | apps/engine/src/http/routes/feedback.ts:132-134 and oauth/ui.ts:102-111,143-145. The feedback form renders with the explicit theme cookie. | automated |
| [cockpit-feedback-fourth-file-does-not-replace-first-three](cockpit-feedback-fourth-file-does-not-replace-first-three.md) | apps/engine/src/http/reference/send-feedback.en.md:23-26 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:184-202. The three-file client limit leaves the first three files intact and reports the rejected fourth. | automated |
| [cockpit-feedback-kind-selection-keeps-draft-text](cockpit-feedback-kind-selection-keeps-draft-text.md) | apps/engine/src/http/reference/send-feedback.en.md:20-27 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:257-286. Switching feedback type retains the typed message and changes the prompt. | automated |
| [cockpit-feedback-removes-only-selected-attachment](cockpit-feedback-removes-only-selected-attachment.md) | apps/engine/src/http/reference/send-feedback.en.md:24-27 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:309-329. Removing one file keeps the other selected file and the message. | automated |
| [cockpit-feedback-whitespace-does-not-enable-send](cockpit-feedback-whitespace-does-not-enable-send.md) | apps/engine/src/http/reference/send-feedback.en.md:22-27 and apps/cockpit/src/features/feedback/feedback-dialog.tsx:429-439. Blank feedback cannot be sent, but a substantive message enables Send. | automated |
| [cockpit-file-cancel-replacement-keeps-content-and-history](cockpit-file-cancel-replacement-keeps-content-and-history.md) | Canceling a selected replacement leaves the current file bytes and revision list untouched. | spec only |
| [cockpit-file-csv-preview-summarizes-truncated-rows](cockpit-file-csv-preview-summarizes-truncated-rows.md) | A CSV preview uses its header, shows the first 20 data rows and reports the full 25-row count. | spec only |
| [cockpit-file-current-revision-sheet-does-not-offer-restore](cockpit-file-current-revision-sheet-does-not-offer-restore.md) | The current revision is labeled current and offers no restore action, unlike the older revision. | spec only |
| [cockpit-file-find-restore-via-released-guide](cockpit-file-find-restore-via-released-guide.md) | Frühere Dateiversion nach der veröffentlichten Anleitung zur Wiederherstellung finden | automated |
| [cockpit-file-image-preview-exposes-filename-and-rendered-image](cockpit-file-image-preview-exposes-filename-and-rendered-image.md) | The image preview renders the saved image and uses its filename as the alternative text. | spec only |
| [cockpit-file-recover-oldest-retained-revision](cockpit-file-recover-oldest-retained-revision.md) | Recover the oldest retained dispatch handbook after the original ages out | spec only |
| [cockpit-file-replace-keeps-workflow-consumer-reference](cockpit-file-replace-keeps-workflow-consumer-reference.md) | Datei in Cockpit ersetzen und bestehenden Workflow weiterverwenden | automated |
| [cockpit-file-restore-cancel-keeps-current-version](cockpit-file-restore-cancel-keeps-current-version.md) | Cancel a restore without changing the current file or its history | automated |
| [cockpit-file-restore-keeps-workflow-consumer-reference](cockpit-file-restore-keeps-workflow-consumer-reference.md) | Frühere Dateiversion wiederherstellen und denselben Workflow ausführen | automated |
| [cockpit-file-version-diff-shows-added-and-removed-lines](cockpit-file-version-diff-shows-added-and-removed-lines.md) | The version comparison shows the original line as removed and the replacement line as added. | spec only |
| [cockpit-file-versions-tab-appears-only-after-replacement](cockpit-file-versions-tab-appears-only-after-replacement.md) | The Versions tab is absent for the first upload and appears after a replacement creates history. | spec only |
| [cockpit-find-source-beyond-loaded-page-limit](cockpit-find-source-beyond-loaded-page-limit.md) | Vorhandene Wissensquelle in großer Liste finden | automated |
| [cockpit-guide-approval-table-preserves-until-revoked-default](cockpit-guide-approval-table-preserves-until-revoked-default.md) | The approval guide gives both finite validity choices and identifies Until revoked as the default. | spec only |
| [cockpit-guide-article-pager-selects-cloud-hosting](cockpit-guide-article-pager-selects-cloud-hosting.md) | A reader can select the Cloud branch directly from the introduction article pager. | spec only |
| [cockpit-guide-browser-back-restores-index-filter](cockpit-guide-browser-back-restores-index-filter.md) | Browser Back after visiting a documentation result restores the prior search and its result set. | automated |
| [cockpit-guide-code-copy-preserves-displayed-snippet](cockpit-guide-code-copy-preserves-displayed-snippet.md) | apps/engine/src/http/reference/run-the-engine.en.md:25-31 and apps/cockpit/src/pages/docs.tsx:507-514. Copy preserves the displayed setup command exactly. | automated |
| [cockpit-guide-config-example-links-to-release-artifact](cockpit-guide-config-example-links-to-release-artifact.md) | The configuration-defaults example points to the published configuration artifact rather than the Compose file. | spec only |
| [cockpit-guide-engine-reference-opens-live-reference-separately](cockpit-guide-engine-reference-opens-live-reference-separately.md) | Open the live engine reference from the guide footer in its own tab while retaining the guide. | automated |
| [cockpit-guide-external-destination-announced-in-accessible-name](cockpit-guide-external-destination-announced-in-accessible-name.md) | Identify a guide link that opens a separate tab from its accessible name before following it. | automated |
| [cockpit-guide-external-link-preserves-reading-tab](cockpit-guide-external-link-preserves-reading-tab.md) | A Compose download link opens separately from the reading tab. | spec only |
| [cockpit-guide-feature-anchor-opens-from-inline-link](cockpit-guide-feature-anchor-opens-from-inline-link.md) | The inline feature index link opens its referenced section. | spec only |
| [cockpit-guide-feature-matrix-exposes-table-headers](cockpit-guide-feature-matrix-exposes-table-headers.md) | The workflow approval field table associates the field and description with column headings. | spec only |
| [cockpit-guide-filter-collapses-single-hosting-option-to-chapter](cockpit-guide-filter-collapses-single-hosting-option-to-chapter.md) | Find one hosting branch in a filtered index without offering the nonmatching branch. | automated |
| [cockpit-guide-find-chapter-using-a-section-heading](cockpit-guide-find-chapter-using-a-section-heading.md) | Find a guide from a term that only occurs in one of its section headings and open the selected chapter. | automated |
| [cockpit-guide-first-chapter-has-no-previous-page](cockpit-guide-first-chapter-has-no-previous-page.md) | The first chapter offers onward navigation but no previous chapter. | spec only |
| [cockpit-guide-german-previous-card-opens-localized-chapter](cockpit-guide-german-previous-card-opens-localized-chapter.md) | The German previous-chapter card names the preceding guide in German and opens that localized article. | automated |
| [cockpit-guide-german-query-finds-heading-without-umlaut](cockpit-guide-german-query-finds-heading-without-umlaut.md) | Find the German first-workflow guide by typing an unaccented form of its accented heading. | automated |
| [cockpit-guide-header-link-returns-to-documentation-index](cockpit-guide-header-link-returns-to-documentation-index.md) | Use a chapter’s own back link to return to the documentation index and open another chapter. | automated |
| [cockpit-guide-highlight-only-the-current-section-in-toc](cockpit-guide-highlight-only-the-current-section-in-toc.md) | Switch headings inside a guide and see the current indicator move to the selected heading. | automated |
| [cockpit-guide-hosting-cross-section-pager-label](cockpit-guide-hosting-cross-section-pager-label.md) | A pager link crossing into another section names that destination section. | spec only |
| [cockpit-guide-image-renders-in-narrow-layout](cockpit-guide-image-renders-in-narrow-layout.md) | The overview illustration scales to the article width. | spec only |
| [cockpit-guide-index-hosting-choice-presents-two-distinct-branches](cockpit-guide-index-hosting-choice-presents-two-distinct-branches.md) | See both hosting choices grouped as one decision and verify they open distinct guides. | automated |
| [cockpit-guide-keyboard-activates-pager](cockpit-guide-keyboard-activates-pager.md) | The next chapter link can be activated with the keyboard while focused. | spec only |
| [cockpit-guide-localized-screenshot-uses-german-asset](cockpit-guide-localized-screenshot-uses-german-asset.md) | The German introduction shows the German illustration and German alt description, not the English asset. | automated |
| [cockpit-guide-missing-chapter-recovers-through-overview](cockpit-guide-missing-chapter-recovers-through-overview.md) | Open an unknown chapter and use Cockpit’s recovery action to return home and reopen a valid guide. | automated |
| [cockpit-guide-multiword-search-intersects-heading-and-title](cockpit-guide-multiword-search-intersects-heading-and-title.md) | Combine a title term and a heading term in one search without returning chapters matching only one term. | automated |
| [cockpit-guide-narrow-layout-expands-section-navigation](cockpit-guide-narrow-layout-expands-section-navigation.md) | On a narrow screen the inline table of contents expands and collapses, restoring usable section links. | automated |
| [cockpit-guide-narrow-toc-can-collapse-without-losing-article](cockpit-guide-narrow-toc-can-collapse-without-losing-article.md) | A narrow reader can close the section list while keeping the current article visible. | spec only |
| [cockpit-guide-numbered-start-path-counts-hosting-choice-once](cockpit-guide-numbered-start-path-counts-hosting-choice-once.md) | Read the numbered start sequence and verify that alternate hosting paths consume a single step. | automated |
| [cockpit-guide-overview-keeps-inline-command-semantic](cockpit-guide-overview-keeps-inline-command-semantic.md) | The inline subkit command is rendered as code within the text. | spec only |
| [cockpit-guide-overview-second-illustration-has-distinct-description](cockpit-guide-overview-second-illustration-has-distinct-description.md) | The documentation-search illustration has its own alternative text, distinct from the dashboard illustration. | spec only |
| [cockpit-guide-pager-declares-chapter-relationship](cockpit-guide-pager-declares-chapter-relationship.md) | Previous and next chapter links declare distinct relationships for assistive clients. | spec only |
| [cockpit-guide-pager-returns-to-previous-chapter](cockpit-guide-pager-returns-to-previous-chapter.md) | The Previous card returns the reader to the stated chapter. | spec only |
| [cockpit-guide-release-stamp-matches-engine-version](cockpit-guide-release-stamp-matches-engine-version.md) | apps/engine/src/http/reference/desktop-sign-in.en.md:48-50 and apps/cockpit/src/pages/docs.tsx:105-116. The documentation footer identifies the current engine release. | automated |
| [cockpit-guide-reopen-filtered-index-from-shared-address](cockpit-guide-reopen-filtered-index-from-shared-address.md) | Reopen a copied search URL in a fresh browser context and restore the same search field and matching rows. | automated |
| [cockpit-guide-screenshot-opens-full-size](cockpit-guide-screenshot-opens-full-size.md) | A guide screenshot opens its original image in a separate tab. | spec only |
| [cockpit-guide-search-hides-unmatched-section-groups](cockpit-guide-search-hides-unmatched-section-groups.md) | The filtered documentation index hides empty section groups while keeping the matching section. | automated |
| [cockpit-guide-self-hosted-choice-opens-engine-setup](cockpit-guide-self-hosted-choice-opens-engine-setup.md) | apps/engine/src/http/reference/intro.en.md:24-29. Run the engine leads from the introduction to the self-hosted guide. | automated |
| [cockpit-guide-setup-steps-retain-list-order](cockpit-guide-setup-steps-retain-list-order.md) | The installation checklist presents six numbered steps in their published order. | spec only |
| [cockpit-guide-shell-example-shows-language-label](cockpit-guide-shell-example-shows-language-label.md) | A fenced Bash example displays its language and real shell text in Cockpit. | automated |
| [cockpit-guide-toc-reopens-linked-section](cockpit-guide-toc-reopens-linked-section.md) | apps/engine/src/http/reference/web-clipper.en.md:31-43 and apps/cockpit/src/pages/docs.tsx:530-548. A guide section can be addressed through the table of contents and reopened using its fragment. | automated |
| [cockpit-guide-trial-result-illustration-identifies-technical-details](cockpit-guide-trial-result-illustration-identifies-technical-details.md) | The trial-result illustration alternative identifies the caller and the collapsed technical details. | spec only |
| [cockpit-help-back-restores-guide-section](cockpit-help-back-restores-guide-section.md) | Zur vorherigen Hilfestelle zurückkehren | automated |
| [cockpit-help-branding-guide-reaches-editor](cockpit-help-branding-guide-reaches-editor.md) | Branding-Editor über den dokumentierten Menüpfad öffnen | automated |
| [cockpit-help-feature-index-opens-localized-branding-guide](cockpit-help-feature-index-opens-localized-branding-guide.md) | Lokales Branding-Kapitel aus dem Funktionsverzeichnis öffnen | automated |
| [cockpit-help-find-exact-budget-setting](cockpit-help-find-exact-budget-setting.md) | Budgetsteuerung über die Hilfe finden | automated |
| [cockpit-inbox-clearing-bulk-selection-keeps-items](cockpit-inbox-clearing-bulk-selection-keeps-items.md) | Clear multiple selected items without changing their persisted state | automated |
| [cockpit-inbox-reset-kind-filter-restores-entries](cockpit-inbox-reset-kind-filter-restores-entries.md) | Choosing All after Support restores the complete Inbox membership without editing an item. | automated |
| [cockpit-inbox-kind-filter-intersects-search](cockpit-inbox-kind-filter-intersects-search.md) | Collected and a search together exclude the matching Support item and nonmatching collected items. | automated |
| [cockpit-inbox-kind-groups-preserve-membership](cockpit-inbox-kind-groups-preserve-membership.md) | Grouping by Kind separates Support and Collected entries. Removing grouping preserves all entries. | automated |
| [cockpit-inbox-original-page-link-retains-source-address](cockpit-inbox-original-page-link-retains-source-address.md) | Inspect the saved original page link for one distinct capture | automated |
| [cockpit-inbox-search-matches-localized-body](cockpit-inbox-search-matches-localized-body.md) | Find a localized phrase in an entry body rather than a title | automated |
| [cockpit-language-override-is-isolated-between-browser-contexts](cockpit-language-override-is-isolated-between-browser-contexts.md) | apps/cockpit/src/lib/locale-store.ts:21-41,64-69. An explicit browser language does not change another browser profile. | automated |
| [cockpit-limit-localized-run-result-utf8](cockpit-limit-localized-run-result-utf8.md) | Lokalisiertes Markdown-Laufergebnis auf 64 KiB begrenzen | automated |
| [cockpit-member-submit-feedback-and-reopen-with-consent](cockpit-member-submit-feedback-and-reopen-with-consent.md) | Feedback an die Workspace-Inbox übergeben und Diagnostik steuern | automated |
| [cockpit-notification-channel-search-finds-platform](cockpit-notification-channel-search-finds-platform.md) | Find channels by platform while excluding a different platform. | automated |
| [cockpit-notification-rule-cancel-keeps-server-state](cockpit-notification-rule-cancel-keeps-server-state.md) | Cancel editing a rule and reopen its original settings. | automated |
| [cockpit-notification-rule-create-links-selected-external-channel](cockpit-notification-rule-create-links-selected-external-channel.md) | Select a specific external channel in the create dialog and verify persisted routing. | automated |
| [cockpit-notification-rule-grouping-reflects-active-state](cockpit-notification-rule-grouping-reflects-active-state.md) | Group the same rules by active state without losing a row. | automated |
| [cockpit-notification-rule-pause-resume-keeps-route](cockpit-notification-rule-pause-resume-keeps-route.md) | Pause and resume the same rule in Cockpit without changing its destination. | automated |
| [cockpit-notification-rule-search-finds-localized-name](cockpit-notification-rule-search-finds-localized-name.md) | Find a rule with a case-insensitive localized name and exclude the other rules. | automated |
| [cockpit-operator-identifies-held-workflow-writes-from-graph](cockpit-operator-identifies-held-workflow-writes-from-graph.md) | Im Laufgraphen erkennen, ob die vorgesehenen Schreibschritte tatsächlich ausgeführt wurden | automated |
| [cockpit-package-preview-cancel-keeps-target-unchanged](cockpit-package-preview-cancel-keeps-target-unchanged.md) | Einen Paketimport nach Vorschau abbrechen und den Zielbestand bewahren | spec only |
| [cockpit-personal-note-archive-moves-to-archived](cockpit-personal-note-archive-moves-to-archived.md) | Archiving a note moves it out of In use and into Archived. | spec only |
| [cockpit-personal-note-confirm-marks-correct](cockpit-personal-note-confirm-marks-correct.md) | Confirm marks the note correct and the note displays Confirmed by you. | spec only |
| [cockpit-personal-note-edit-retains-earlier-text](cockpit-personal-note-edit-retains-earlier-text.md) | Edit replaces the text and keeps the original under Earlier versions. | spec only |
| [cockpit-personal-note-export-omits-archived-markdown](cockpit-personal-note-export-omits-archived-markdown.md) | The downloaded Markdown includes the active note and excludes an archived note. | spec only |
| [cockpit-personal-note-forget-removes-record](cockpit-personal-note-forget-removes-record.md) | Confirmed Forget permanently removes the note while another note still exists. | spec only |
| [cockpit-personal-note-restore-moves-to-in-use](cockpit-personal-note-restore-moves-to-in-use.md) | Restoring an archived note puts it back in the In use list. | spec only |
| [cockpit-publish-first-declared-summary](cockpit-publish-first-declared-summary.md) | Die vorgesehene erste Markdown-Zusammenfassung veröffentlichen | automated |
| [cockpit-publish-transformed-dispatch-handoff](cockpit-publish-transformed-dispatch-handoff.md) | Transformierte Einsatzübergabe im gespeicherten Lauf veröffentlichen | automated |
| [cockpit-read-only-workflow-handoff](cockpit-read-only-workflow-handoff.md) | Open a handed-off workflow with read-only controls | spec only |
| [cockpit-release-history-expands-older-versions](cockpit-release-history-expands-older-versions.md) | apps/engine/src/http/reference/execution-identity-and-permission.en.md:52 and apps/cockpit/src/features/pwa/ui/release-notes-dialog.tsx:20-23,39-56. Changes can show older releases while preserving the currently visible release notes. | automated |
| [cockpit-rename-workspace-refresh-member-and-served-manifest](cockpit-rename-workspace-refresh-member-and-served-manifest.md) | Workspace umbenennen und neuen Namen für Mitglieder sowie im App-Manifest lesen | spec only |
| [cockpit-reopen-workflow-after-runtime-outage](cockpit-reopen-workflow-after-runtime-outage.md) | Recover access to a saved workflow after a runtime outage | spec only |
| [cockpit-repair-invalid-request-path](cockpit-repair-invalid-request-path.md) | Recover from a rejected request path and keep the repaired value | spec only |
| [cockpit-resume-pending-second-approval-after-engine-restart](cockpit-resume-pending-second-approval-after-engine-restart.md) | Wartende zweite Freigabe nach sauberem Engine-Neustart abschließen | spec only |
| [cockpit-settings-help-opens-documentation-index-through-local-installation](cockpit-settings-help-opens-documentation-index-through-local-installation.md) | Open documentation from the Settings Help row and stay inside the current local Cockpit installation. | automated |
| [cockpit-settings-help-report-opens-bug-composer-without-sending](cockpit-settings-help-report-opens-bug-composer-without-sending.md) | Open the report form from Settings Help, see the bug mode, and close the composer without submitting. | automated |
| [cockpit-settings-history-restores-previous-area-and-forward-panel](cockpit-settings-history-restores-previous-area-and-forward-panel.md) | Use browser Back and Forward between settings areas and restore the corresponding visible panel. | automated |
| [cockpit-settings-narrow-picker-opens-workspace-without-sidebar](cockpit-settings-narrow-picker-opens-workspace-without-sidebar.md) | Switch settings area from the narrow-screen picker and reopen the correct workspace panel. | automated |
| [cockpit-settings-wide-navigation-marks-only-current-area](cockpit-settings-wide-navigation-marks-only-current-area.md) | Navigate between profile and workspace and expose exactly one current section in the wide settings sidebar. | automated |
| [cockpit-settings-workspace-link-reopens-in-independent-context](cockpit-settings-workspace-link-reopens-in-independent-context.md) | Reopen a saved Workspace settings link in a separate browser context and see the same saved workspace name. | automated |
| [cockpit-skills-category-inventory-filter-b](cockpit-skills-category-inventory-filter-b.md) | Isolate skills by category | automated |
| [cockpit-skills-inventory-column-toggle-b](cockpit-skills-inventory-column-toggle-b.md) | Hide and restore the scope table column | automated |
| [cockpit-skills-inventory-name-sort-b](cockpit-skills-inventory-name-sort-b.md) | Reverse the skill listing by name | automated |
| [cockpit-skills-inventory-reopen-detail-b](cockpit-skills-inventory-reopen-detail-b.md) | Open a skill row and reopen its detail URL | automated |
| [cockpit-skills-status-inventory-group-b](cockpit-skills-status-inventory-group-b.md) | Group records by lifecycle status | automated |
| [cockpit-skills-unicode-inventory-search-b](cockpit-skills-unicode-inventory-search-b.md) | Find a skill by non-ASCII text in its body | automated |
| [cockpit-source-add-form-requires-nonempty-content](cockpit-source-add-form-requires-nonempty-content.md) | A text source without content remains unsaved, and the filled form subsequently creates the intended document. | spec only |
| [cockpit-source-cancel-add-leaves-inventory-unchanged](cockpit-source-cancel-add-leaves-inventory-unchanged.md) | Cancel a filled add-source dialog and verify no source was saved. | automated |
| [cockpit-source-cancel-text-edit-keeps-original](cockpit-source-cancel-text-edit-keeps-original.md) | Cancelling a modified body clears the draft without changing the independent stored source. | spec only |
| [cockpit-source-clear-review-removes-stored-date](cockpit-source-clear-review-removes-stored-date.md) | Clearing an existing date and saving removes the review date on independent readback. | spec only |
| [cockpit-source-create-inline-preserves-localized-heading-and-text](cockpit-source-create-inline-preserves-localized-heading-and-text.md) | Create a localized text source through the browser and reopen the persisted content. | automated |
| [cockpit-source-due-review-links-overview-to-exact-source](cockpit-source-due-review-links-overview-to-exact-source.md) | Plan a review and follow the due reminder from the Inbox to that source. | automated |
| [cockpit-source-edit-text-keeps-identity](cockpit-source-edit-text-keeps-identity.md) | Saving a new text revision preserves the source identity and independently reopens the updated document. | spec only |
| [cockpit-source-facts-expose-stable-reference](cockpit-source-facts-expose-stable-reference.md) | The source facts include a reusable source reference derived from the stored slug and the same record ID. | spec only |
| [cockpit-source-list-category-filter-excludes-other-block](cockpit-source-list-category-filter-excludes-other-block.md) | The category chip filters out sources from the other block while leaving the selected records in their stored category. | spec only |
| [cockpit-source-list-empty-search-reset-restores-rows](cockpit-source-list-empty-search-reset-restores-rows.md) | An unmatched search shows an explicit empty state, and resetting restores the original inventory. | spec only |
| [cockpit-source-list-keyboard-opens-exact-record](cockpit-source-list-keyboard-opens-exact-record.md) | Pressing Enter on a focused source row opens that source rather than the neighboring records. | spec only |
| [cockpit-source-list-name-sort-toggles-direction](cockpit-source-list-name-sort-toggles-direction.md) | The source-name header reverses the order of the loaded names and exposes the direction to assistive clients. | spec only |
| [cockpit-source-list-section-sort-ranks-bundle](cockpit-source-list-section-sort-ranks-bundle.md) | Sorting by sections ranks the two-document bundle ahead of sources with one section. | spec only |
| [cockpit-source-list-summary-counts-filtered-sections](cockpit-source-list-summary-counts-filtered-sections.md) | Searching for a two-section bundle updates the summary to one source and two sections. | spec only |
| [cockpit-source-preview-renders-unsaved-markdown-without-writing](cockpit-source-preview-renders-unsaved-markdown-without-writing.md) | Preview renders a draft heading without replacing the saved source text. | spec only |
| [cockpit-source-raw-toggle-reveals-markdown-markup](cockpit-source-raw-toggle-reveals-markdown-markup.md) | Switch an existing source from rendered content to raw Markdown and back. | automated |
| [cockpit-source-review-date-cancel-retains-persisted-deadline](cockpit-source-review-date-cancel-retains-persisted-deadline.md) | Cancel an edit to the existing review deadline without writing a new one. | automated |
| [cockpit-source-section-raw-mode-keeps-selected-document](cockpit-source-section-raw-mode-keeps-selected-document.md) | Turning raw mode on and off within a selected section leaves the same document selected. | spec only |
| [cockpit-source-section-selection-survives-reload-and-back](cockpit-source-section-selection-survives-reload-and-back.md) | Open one of several source sections, reload its link and return to the section list. | automated |
| [cockpit-source-toggle-activity-without-deleting-content](cockpit-source-toggle-activity-without-deleting-content.md) | Toggling active status off and on preserves the original document and source identity. | spec only |
| [cockpit-source-toolbar-inserts-emphasis-without-saving](cockpit-source-toolbar-inserts-emphasis-without-saving.md) | The Markdown formatting toolbar wraps a selected word without committing the draft. | spec only |
| [cockpit-source-unchanged-review-date-disables-save](cockpit-source-unchanged-review-date-disables-save.md) | An unchanged review date cannot be resubmitted, and changing it enables the save action. | spec only |
| [cockpit-source-usage-identifies-unlinked-source](cockpit-source-usage-identifies-unlinked-source.md) | A fresh global source with no named workflow uses shows the global availability message instead of an empty unlabeled panel. | spec only |
| [cockpit-source-version-history-shows-initial-version](cockpit-source-version-history-shows-initial-version.md) | The Versions tab lists the initial version and marks it current before any revision. | spec only |
| [cockpit-source-view-category-and-query-intersection](cockpit-source-view-category-and-query-intersection.md) | Combine a category selection with a text query and exclude both single-filter controls. | automated |
| [cockpit-source-view-status-labels-preserve-inventory](cockpit-source-view-status-labels-preserve-inventory.md) | Read active and inactive source labels while retaining the complete Sources inventory. | automated |
| [cockpit-source-view-group-link-retains-mode-after-reload](cockpit-source-view-group-link-retains-mode-after-reload.md) | Reopen the generated grouping URL and retain its grouping and inventory. | automated |
| [cockpit-source-view-group-reset-restores-ungrouped-inventory](cockpit-source-view-group-reset-restores-ungrouped-inventory.md) | Reset grouping without dropping or duplicating any source. | automated |
| [cockpit-source-view-kind-groups-retain-exact-source-membership](cockpit-source-view-kind-groups-retain-exact-source-membership.md) | Group by source kind and compare each group with the independent source inventory. | automated |
| [cockpit-source-view-query-link-opens-filtered-inventory-after-reload](cockpit-source-view-query-link-opens-filtered-inventory-after-reload.md) | Reopen the actual generated query URL and retain the filtered result. | automated |
| [cockpit-system-theme-follows-changing-browser](cockpit-system-theme-follows-changing-browser.md) | apps/cockpit/src/lib/theme-store.ts:21-25,31-51. System appearance tracks the browser preference after an explicit choice is cleared. | automated |
| [cockpit-task-handoff-retains-selected-completed-run-context](cockpit-task-handoff-retains-selected-completed-run-context.md) | Genau den ausgewählten abgeschlossenen Aufgabenlauf an den Workflow-Chat übergeben | automated |
| [cockpit-timezone-dismissing-search-keeps-pending-selection](cockpit-timezone-dismissing-search-keeps-pending-selection.md) | apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:35-45,80-92 | automated |
| [cockpit-timezone-empty-search-recovers-in-place](cockpit-timezone-empty-search-recovers-in-place.md) | apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:71-95 | automated |
| [cockpit-timezone-picker-reopens-with-fresh-search](cockpit-timezone-picker-reopens-with-fresh-search.md) | Dismissing the timezone picker clears its search when reopened, preserves the stored timezone (including null), and keeps the stored zone or, when unset, the browser timezone selected. | automated |
| [cockpit-timezone-search-matches-multitoken-city](cockpit-timezone-search-matches-multitoken-city.md) | apps/cockpit/src/lib/timezones.ts:17-24 | automated |
| [cockpit-upload-queue-clear-keeps-completed-files](cockpit-upload-queue-clear-keeps-completed-files.md) | Clear the completed queue without removing stored files | automated |
| [cockpit-upload-queue-completes-multiple-distinct-files](cockpit-upload-queue-completes-multiple-distinct-files.md) | Verify that a single chooser selection commits two distinct files | automated |
| [cockpit-upload-queue-existing-duplicate-opens-original](cockpit-upload-queue-existing-duplicate-opens-original.md) | Open the stored original from a duplicate upload notice | automated |
| [cockpit-upload-queue-preview-switches-and-closes](cockpit-upload-queue-preview-switches-and-closes.md) | Switch and close the local preview for queued text files | automated |
| [cockpit-upload-queue-roundtrips-localized-filename-and-bytes](cockpit-upload-queue-roundtrips-localized-filename-and-bytes.md) | Upload and reopen a localized filename and text | automated |
| [cockpit-upload-queue-same-batch-dedup-control](cockpit-upload-queue-same-batch-dedup-control.md) | Store one copy of two selections with identical content and keep a different third file | automated |
| [cockpit-user-adds-stdio-command-for-review](cockpit-user-adds-stdio-command-for-review.md) | Save a local MCP server by command in the connector wizard and review it before allowing it. | automated |
| [cockpit-workspace-combined-name-and-zone-save](cockpit-workspace-combined-name-and-zone-save.md) | apps/engine/src/api/workspace-schemas.ts:29-36 | automated |
| [cockpit-workspace-discard-rename-keeps-brand](cockpit-workspace-discard-rename-keeps-brand.md) | apps/engine/src/http/reference/cockpit-branding.en.md:22-26 and apps/cockpit/src/features/settings/ui/settings-rows.tsx:1073-1080. Discarding a pending rename leaves the saved name, wordmark and title unchanged. | automated |
| [cockpit-workspace-discard-timezone-change](cockpit-workspace-discard-timezone-change.md) | apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-60 | automated |
| [cockpit-workspace-language-reopens-after-save](cockpit-workspace-language-reopens-after-save.md) | apps/engine/src/api/operations/identity-workspace.ts:121-153 | automated |
| [cockpit-workspace-name-input-stops-at-limit](cockpit-workspace-name-input-stops-at-limit.md) | apps/engine/src/api/workspace-schemas.ts:10-15 | automated |
| [cockpit-workspace-name-trims-outer-spaces-on-save](cockpit-workspace-name-trims-outer-spaces-on-save.md) | apps/engine/src/api/workspace-schemas.ts:10-15 | automated |
| [cockpit-workspace-reload-discards-unsaved-name](cockpit-workspace-reload-discards-unsaved-name.md) | apps/cockpit/src/features/settings/ui/settings-workspace.tsx:88-101 | automated |
| [cockpit-workspace-rename-refreshes-branded-title](cockpit-workspace-rename-refreshes-branded-title.md) | Rename a branded workspace and see its new name after reload | automated |
| [cockpit-workspace-returning-name-to-original-clears-dirty-state](cockpit-workspace-returning-name-to-original-clears-dirty-state.md) | apps/cockpit/src/features/settings/ui/settings-rows.tsx:1052-1089. Returning the workspace name to its saved value leaves no change to save. | automated |
| [cockpit-workspace-timezone-keyboard-selection](cockpit-workspace-timezone-keyboard-selection.md) | apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:71-92. Selecting the matching command option applies the zone. | automated |
| [cockpit-workspace-timezone-save-reopens](cockpit-workspace-timezone-save-reopens.md) | apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-60. Saving the workspace timezone applies the selected value and it remains selected after reload. | automated |
| [cockpit-workspace-zone-shared-across-browser-timezones](cockpit-workspace-zone-shared-across-browser-timezones.md) | apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-62 | automated |
| [confidential-auth-failure-cockpit-reconnect-action-misroutes](confidential-auth-failure-cockpit-reconnect-action-misroutes.md) | Aus vertraulichem Anmeldefehler zur betroffenen Verbindung wechseln | automated |
| [confidential-run-retains-safe-auth-diagnosis](confidential-run-retains-safe-auth-diagnosis.md) | Vertraulichen Anmeldefehler diagnostizieren ohne Antwortdetails offenzulegen | spec only |
| [connector-cockpit-edit-and-restore-https](connector-cockpit-edit-and-restore-https.md) | HTTPS-Connector im Cockpit ändern und zurücksetzen | spec only |
| [connector-cockpit-rename-existing-http](connector-cockpit-rename-existing-http.md) | Bestehenden HTTP-Connector umbenennen | automated |
| [connector-disable-bound-workflow-and-recover](connector-disable-bound-workflow-and-recover.md) | Gebundenen Connector gezielt deaktivieren und wieder freigeben | spec only |
| [connector-egress-strict-blocks-loopback-target](connector-egress-strict-blocks-loopback-target.md) | Loopback-Ziel eines Connectors mit striktem Egress sperren | spec only |
| [consumer-open-dynamic-columns-spreadsheet-report](consumer-open-dynamic-columns-spreadsheet-report.md) | Spaltengeordneten Tabellenbericht als separater Empfänger öffnen | spec only |
| [conversation-member-hide-unhide-retains-history](conversation-member-hide-unhide-retains-history.md) | Gespräch ausblenden und wieder sichtbar machen | automated |
| [conversation-member-persist-separate-turns](conversation-member-persist-separate-turns.md) | Gesprächsbeiträge dauerhaft und getrennt speichern | automated |
| [conversation-member-rename-find-same-thread](conversation-member-rename-find-same-thread.md) | Umbenanntes Gespräch suchen und wieder öffnen | automated |
| [conversation-resume-promotes-updated-thread](conversation-resume-promotes-updated-thread.md) | Fortgesetztes Gespräch nach Aktualität wiederfinden | automated |
| [curator-reopens-conversation-after-implicit-policy-read](curator-reopens-conversation-after-implicit-policy-read.md) | Gespräch nach implizitem Lesen einer Wissensquelle aus Usage öffnen | spec only |
| [curator-replaces-active-intake-skill](curator-replaces-active-intake-skill.md) | Aktiven Intake-Skill durch geprüfte Fassung ersetzen | spec only |
| [curator-rereviews-changed-intake-skill-proposal](curator-rereviews-changed-intake-skill-proposal.md) | Veraltete Skill-Prüfung mit neuer Quellrevision fortsetzen | spec only |
| [dispatcher-books-approved-handoff-in-selected-google-calendar](dispatcher-books-approved-handoff-in-selected-google-calendar.md) | Book the approved dispatch handoff at the intended local time in the selected calendar | spec only |
| [dispatcher-builds-complete-paginated-calendar-handoff-list](dispatcher-builds-complete-paginated-calendar-handoff-list.md) | Build a complete handoff list for the selected shift window and calendar | spec only |
| [dispatcher-plans-from-moved-and-cancelled-series-occurrences](dispatcher-plans-from-moved-and-cancelled-series-occurrences.md) | Plan dispatch coverage from the actual occurrences of a changed briefing series | spec only |
| [dispatcher-reschedules-the-selected-existing-calendar-handoff](dispatcher-reschedules-the-selected-existing-calendar-handoff.md) | Reschedule the selected existing dispatch handoff and preserve its identity | spec only |
| [dns-operator-list-zones-visible-to-scoped-cloudflare-token](dns-operator-list-zones-visible-to-scoped-cloudflare-token.md) | List only zones visible to the bound Cloudflare token with the shipped recipe | spec only |
| [dns-operator-read-all-cloudflare-zones-across-page-boundary](dns-operator-read-all-cloudflare-zones-across-page-boundary.md) | Read every Cloudflare zone when the result crosses the 50-zone page boundary | spec only |
| [document-package-reopen-corrected-handover-in-another-installation](document-package-reopen-corrected-handover-in-another-installation.md) | Deliver a corrected dock handover to a receiving member in another installation. | spec only |
| [dynamodb-read-customer-timeline-window](dynamodb-read-customer-timeline-window.md) | Show only CUS-A events in the inclusive two-day window in ascending sort-key order. | spec only |
| [dynamodb-reopen-shipment-by-composite-key](dynamodb-reopen-shipment-by-composite-key.md) | Read precisely the CUS-A shipment among matching SHIP-18 references. | spec only |
| [dynamodb-resume-shipment-scan-without-gaps](dynamodb-resume-shipment-scan-without-gaps.md) | Continue with each actual LastEvaluatedKey and see every seeded composite key exactly once. | spec only |
| [dynamodb-write-and-reopen-typed-shipment-receipt](dynamodb-write-and-reopen-typed-shipment-receipt.md) | Write a new receipt and reopen the exact string, decimal, boolean and null values. | spec only |
| [execution-history-reconstruct-workflow-failures-while-new-run-completes](execution-history-reconstruct-workflow-failures-while-new-run-completes.md) | Follow returned cursors to recover every original failed run once, newest first, across a new matching completion. | spec only |
| [execution-history-reopen-later-failure-after-filter-change](execution-history-reopen-later-failure-after-filter-change.md) | Return to a workflow failure filter and reopen the same older failed step from a later Cockpit page. | spec only |
| [execution-reviewer-distinguishes-caller-from-approver-in-parent-and-child](execution-reviewer-distinguishes-caller-from-approver-in-parent-and-child.md) | Auslösendes Mitglied und freigebenden Admin bei Eltern- und Kindlauf auseinanderhalten | spec only |
| [feedback-explicit-attachment-only-excludes-diagnostics](feedback-explicit-attachment-only-excludes-diagnostics.md) | Expliziten Anhang ohne Diagnostik an die Inbox übergeben | automated |
| [feedback-offline-queue-authored-time-attachment-exactly-once](feedback-offline-queue-authored-time-attachment-exactly-once.md) | Offline-Feedback nach Verbindung genau einmal zustellen | automated |
| [feedback-rejected-file-retains-draft-reselection](feedback-rejected-file-retains-draft-reselection.md) | Nach abgewiesenem Anhang den Entwurf behalten und Datei neu wählen | automated |
| [file-curator-recovers-after-restore-content-conflict](file-curator-recovers-after-restore-content-conflict.md) | Eine frühere Fassung nach Entfernen der Dateikollision wiederherstellen | spec only |
| [file-operator-page-through-exact-owner-attachments](file-operator-page-through-exact-owner-attachments.md) | Alle Anhänge des gewählten Objekts seitenweise erfassen | automated |
| [file-operator-retire-all-earlier-revisions](file-operator-retire-all-earlier-revisions.md) | Auch frühere Revisionen einer zurückgezogenen Datei entfernen | automated |
| [file-steward-reclassify-in-reopened-category](file-steward-reclassify-in-reopened-category.md) | Eine Datei im richtigen Arbeitsbestand ablegen | automated |
| [file-steward-validate-category-archive-for-handoff](file-steward-validate-category-archive-for-handoff.md) | Freigegebene Dateien als eigenständig lesbares Paket weitergeben | automated |
| [finance-cache-origin-missing-data-displayed-as-zero](finance-cache-origin-missing-data-displayed-as-zero.md) | Fehlende Cache-Daten von gemeldeter Null unterscheiden | automated |
| [finance-investigate-failed-call-by-result-and-conversation](finance-investigate-failed-call-by-result-and-conversation.md) | Fehlgeschlagenen KI-Aufruf bis zur richtigen Unterhaltung prüfen | automated |
| [finance-investigate-largest-person-spend-contributor](finance-investigate-largest-person-spend-contributor.md) | Größten Kostentreiber bis zur richtigen Unterhaltung prüfen | automated |
| [finance-reconcile-usage-csv-utc](finance-reconcile-usage-csv-utc.md) | Nutzungsdaten nach UTC-Zeitintervall abgleichen | automated |
| [first-time-job-services-personalize-chat-home-and-new-chat](first-time-job-services-personalize-chat-home-and-new-chat.md) | Prepare the same personal first job from Chat home and a new chat | automated |
| [first-time-setup-defer-saves-recommended-answers](first-time-setup-defer-saves-recommended-answers.md) | Ersteinrichtung zurückstellen und nach Neuanmeldung direkt einsteigen | automated |
| [first-time-task-uses-personal-environment-on-create](first-time-task-uses-personal-environment-on-create.md) | Aufgabe in der persönlich gewählten Umgebung anlegen | automated |
| [first-use-task-test-default-without-connectors](first-use-task-test-default-without-connectors.md) | Aufgabe im neuen Workspace ohne Konnektoren in Test anlegen | automated |
| [first-use-unknown-approver-binds-after-admin-invites](first-use-unknown-approver-binds-after-admin-invites.md) | Noch unbekannte Freigabeperson nach Einladung automatisch zuordnen | automated |
| [forms-registration-capture-reviewed-letter-on-isolated-http-transport](forms-registration-capture-reviewed-letter-on-isolated-http-transport.md) | Geprüften Formularbrief mit richtigem Empfänger im isolierten HTTP-Empfänger erfassen | spec only |
| [ga4-analyst-top-pages](ga4-analyst-top-pages.md) | Prioritize the highest-viewed page on the selected GA4 property | spec only |
| [ga4-analyst-traffic-sources](ga4-analyst-traffic-sources.md) | Compare the leading acquisition source with the runner-up on the selected GA4 property | spec only |
| [google-chat-diagnose-disabled-api-and-retest-same-connector](google-chat-diagnose-disabled-api-and-retest-same-connector.md) | Deaktivierte Google-Chat-API erkennen und denselben Connector erneut prüfen | automated |
| [handoff-open-two-local-times-for-one-instant](handoff-open-two-local-times-for-one-instant.md) | Regionale Übergabezeiten separat öffnen und denselben Zeitpunkt bestätigen | spec only |
| [http-async-publish-one-report-after-lost-acceptance](http-async-publish-one-report-after-lost-acceptance.md) | Tagesabschluss nach verlorener Annahmebestätigung genau einmal zustellen | spec only |
| [hubspot-forecast-map-deals-with-configured-transform](hubspot-forecast-map-deals-with-configured-transform.md) | Forecast-Deals den passenden Stufen und Eigentümern zuordnen | automated |
| [hubspot-postmortem-produce-due-digest-and-watermark](hubspot-postmortem-produce-due-digest-and-watermark.md) | Fällige HubSpot-Postmortems ermitteln und Wasserzeichen speichern | automated |
| [hubspot-sales-create-and-reopen-configured-contact](hubspot-sales-create-and-reopen-configured-contact.md) | Konfigurierten HubSpot-Kontakt anlegen und erneut öffnen | automated |
| [hubspot-sales-find-existing-homonym-by-exact-email](hubspot-sales-find-existing-homonym-by-exact-email.md) | Find the exact existing customer among same-name HubSpot contacts | spec only |
| [hubspot-support-recover-open-queue-across-pages](hubspot-support-recover-open-queue-across-pages.md) | Offene Supporttickets über mehrere Seiten finden | automated |
| [inbound-webhook-reject-wrong-signing-secret](inbound-webhook-reject-wrong-signing-secret.md) | Webhook-Zustellung mit falschem Signaturschlüssel abweisen | spec only |
| [installed-cockpit-member-replaces-revoked-bookmark](installed-cockpit-member-replaces-revoked-bookmark.md) | Widerrufene Cockpit-App-Adresse durch einen neuen Bereich ersetzen | spec only |
| [installed-cockpit-member-shortcuts-preserve-workspace-scope](installed-cockpit-member-shortcuts-preserve-workspace-scope.md) | Chat, Aufgaben und Inbox über Web-App-Verknüpfungen öffnen | automated |
| [installed-cockpit-member-signout-preserves-regular-session](installed-cockpit-member-signout-preserves-regular-session.md) | In der Cockpit-Web-App abmelden und im normalen Cockpit weiterarbeiten | spec only |
| [installed-cockpit-offline-tasks-recover-via-service-worker](installed-cockpit-offline-tasks-recover-via-service-worker.md) | Offline-Aufgabenansicht über Erneut versuchen wiederherstellen | automated |
| [installed-cockpit-share-preview-confirms-bytes-and-cancel-keeps-inbox](installed-cockpit-share-preview-confirms-bytes-and-cancel-keeps-inbox.md) | Geteilte Inhalte vor dem Sammeln bestätigen oder verwerfen | automated |
| [intake-binary-recover-lost-ack-with-original-request-id](intake-binary-recover-lost-ack-with-original-request-id.md) | Binäre Aufnahme nach verlorener Quittung ohne Duplikat wiederholen | spec only |
| [intake-binary-review-preserves-original-file](intake-binary-review-preserves-original-file.md) | Binären Beleg prüfen und Originaldatei beim Bearbeiten erhalten | spec only |
| [intake-cockpit-confirm-member-knowledge-handoff](intake-cockpit-confirm-member-knowledge-handoff.md) | Inbox-Vorschlag bestätigen und Wissen an Mitglied übergeben | spec only |
| [intake-confirmation-history-survives-reload](intake-confirmation-history-survives-reload.md) | Bestätigungsentscheidung nach Neuanmeldung wiederfinden | spec only |
| [intake-curator-appends-approved-material-without-overwriting-guide](intake-curator-appends-approved-material-without-overwriting-guide.md) | Add a reviewed supplement while retaining an existing guide | spec only |
| [intake-curator-confirms-combined-source-with-all-originals](intake-curator-confirms-combined-source-with-all-originals.md) | Publish one synthesized source and retain both capture origins | spec only |
| [intake-curator-confirms-first-skill-for-agent-briefing](intake-curator-confirms-first-skill-for-agent-briefing.md) | Publish a first domain skill so another reader can use it in an agent briefing | spec only |
| [intake-curator-distinguishes-same-title-captures-by-group](intake-curator-distinguishes-same-title-captures-by-group.md) | Open the intended original among same-title captures grouped by category | spec only |
| [intake-curator-protects-restored-item-during-bulk-deletion](intake-curator-protects-restored-item-during-bulk-deletion.md) | Keep an item restored during a pending bulk deletion | spec only |
| [intake-curator-requires-cockpit-session-for-publishing](intake-curator-requires-cockpit-session-for-publishing.md) | Require a human Cockpit confirmation before publishing a proposed source | spec only |
| [intake-curator-reviews-category-without-using-unrelated-items](intake-curator-reviews-category-without-using-unrelated-items.md) | Start a category-scoped review and reopen the selected intake items in chat | spec only |
| [intake-member-download-original-via-attachment-id](intake-member-download-original-via-attachment-id.md) | Originaldatei aus einer Inbox-Aufnahme herunterladen | automated |
| [intake-original-link-opens-correct-source](intake-original-link-opens-correct-source.md) | Gleichnamige Vorschlagsquellen sicher unterscheiden | spec only |
| [intake-reject-preserves-unrelated-proposal](intake-reject-preserves-unrelated-proposal.md) | Nur den abgelehnten Inbox-Vorschlag schließen | spec only |
| [intake-stale-confirmation-does-not-archive-active-skill](intake-stale-confirmation-does-not-archive-active-skill.md) | Aktiven Skill vor einer veralteten Ersetzung schützen | spec only |
| [intake-two-source-preview-refresh-is-scoped](intake-two-source-preview-refresh-is-scoped.md) | Eine von zwei Vorschlagsquellen aktualisieren | spec only |
| [intake-withdraw-source-before-confirm](intake-withdraw-source-before-confirm.md) | Zurückgezogene Quelle vor Veröffentlichung schützen | spec only |
| [intercom-support-reply-to-correct-same-name-contact](intercom-support-reply-to-correct-same-name-contact.md) | Richtigem gleichnamigen Intercom-Kontakt im bestehenden Thread antworten | spec only |
| [intercom-trial-nurture-rerun-persists-returning-cohort-state](intercom-trial-nurture-rerun-persists-returning-cohort-state.md) | Wiederkehrende Trial-Kohorte zweimal mit persistiertem Status prüfen | automated |
| [keyboard-create-inbox-note](keyboard-create-inbox-note.md) | Inbox-Notiz per Tastatur speichern | automated |
| [keyboard-dismiss-destructive-dialog-restores-focus](keyboard-dismiss-destructive-dialog-restores-focus.md) | Löschdialog verlassen und Fokus zurückerhalten | automated |
| [keyboard-find-existing-inbox-note](keyboard-find-existing-inbox-note.md) | Vorhandene Inbox-Notiz per Tastatur öffnen | automated |
| [knowledge-cockpit-restore-publishes-earlier-rule-to-fresh-member-search](knowledge-cockpit-restore-publishes-earlier-rule-to-fresh-member-search.md) | Frühere Richtlinie wiederherstellen und als Mitglied finden | spec only |
| [knowledge-cockpit-source-restore-retains-existing-member-handoff](knowledge-cockpit-source-restore-retains-existing-member-handoff.md) | Bestehende Gesprächsübergabe nach Wiederherstellung der Quelle öffnen | spec only |
| [knowledge-curator-cancels-unsaved-cockpit-markdown-edit](knowledge-curator-cancels-unsaved-cockpit-markdown-edit.md) | Cancel an unsaved source edit in Cockpit | spec only |
| [knowledge-curator-reactivates-paused-guide-for-member-search](knowledge-curator-reactivates-paused-guide-for-member-search.md) | Reactivate the same paused source in Cockpit and make its latest approved guidance searchable to a fresh member without changing its history or sibling. | automated |
| [knowledge-package-admit-source-to-destination-members](knowledge-package-admit-source-to-destination-members.md) | Handbuch paketieren und im Ziel für Mitglieder freigeben | automated |
| [knowledge-package-report-destination-edit-conflict](knowledge-package-report-destination-edit-conflict.md) | Lokale Änderung beim erneuten Wissensimport als Konflikt erkennen | automated |
| [knowledge-reader-finds-punctuated-source-name-in-cockpit](knowledge-reader-finds-punctuated-source-name-in-cockpit.md) | Find a punctuated source name in Cockpit | spec only |
| [knowledge-review-oldest-retained-source-version](knowledge-review-oldest-retained-source-version.md) | After 51 saved editions, a fresh curator can identify and read the oldest retained edition, compare with the current edition, and confirm the sibling was unaffected. | spec only |
| [knowledge-review-source-change-attribution-and-diff](knowledge-review-source-change-attribution-and-diff.md) | A different reader can review the exact correction, reason, author and save time while the sibling source keeps its original content and history. | spec only |
| [knowledge-source-usage-link-retains-identity-after-conversation-rename](knowledge-source-usage-link-retains-identity-after-conversation-rename.md) | Quellbezogenen Usage-Link nach Gesprächsumbenennung weiterverwenden | spec only |
| [knowledge-source-usage-reopen-explicitly-linked-conversation](knowledge-source-usage-reopen-explicitly-linked-conversation.md) | Über Usage der richtigen Wissensquelle zum verknüpften Gespräch gelangen | spec only |
| [learned-skill-approve-and-reuse-in-domain-briefing](learned-skill-approve-and-reuse-in-domain-briefing.md) | Freigegebene Praxis im passenden Briefing nutzen | spec only |
| [learned-skill-reject-unsuitable-practice](learned-skill-reject-unsuitable-practice.md) | Ungeeigneten Skill-Vorschlag ablehnen | spec only |
| [linear-move-issue-through-team-states](linear-move-issue-through-team-states.md) | Linear-Aufgabe durch die Teamstatus bewegen | automated |
| [linear-plan-selected-team-cycle-and-open-queue](linear-plan-selected-team-cycle-and-open-queue.md) | Zyklus und offene Aufgaben des ausgewählten Linear-Teams planen | automated |
| [local-workspace-user-sees-exact-stdio-command-in-cockpit-dialog](local-workspace-user-sees-exact-stdio-command-in-cockpit-dialog.md) | See exactly which program, arguments, environment variable names and folder SubKit will run before I allow a local MCP server, and know that nothing runs before I do. | automated |
| [log-operator-preserve-repeated-hour-boundary-in-cloudwatch-recipe](log-operator-preserve-repeated-hour-boundary-in-cloudwatch-recipe.md) | Use the released CloudWatch Filter log events recipe to distinguish the two occurrences of the Berlin fallback hour and reopen only the events within each requested lower bound. | spec only |
| [mailchimp-marketer-select-audience-and-segment-tags](mailchimp-marketer-select-audience-and-segment-tags.md) | Mailchimp-Zielgruppe und ihre Segment-Tags identifizieren | spec only |
| [mailchimp-read-intended-campaign-engagement](mailchimp-read-intended-campaign-engagement.md) | Kennzahlen der echten Mailchimp-Kampagne unter ähnlichen Namen abrufen | spec only |
| [mailchimp-subscriber-joins-intended-audience](mailchimp-subscriber-joins-intended-audience.md) | Mailchimp-Abonnent über einen konfigurierten Workflow der richtigen Liste hinzufügen | spec only |
| [markdown-attachment-to-searchable-source](markdown-attachment-to-searchable-source.md) | Markdown-Anhang unverändert bis ins Wissen übernehmen | automated |
| [mcp-admin-revoke-only-selected-oauth-client](mcp-admin-revoke-only-selected-oauth-client.md) | Revoke only the selected OAuth client | spec only |
| [mcp-approval-language-switch-retains-pending-decision](mcp-approval-language-switch-retains-pending-decision.md) | Decline the same pending decision after switching review languages | spec only |
| [mcp-approval-replay-cannot-apply-a-second-workflow-mutation](mcp-approval-replay-cannot-apply-a-second-workflow-mutation.md) | Prevent a one-time approval from applying a second update | spec only |
| [mcp-auditor-distinguish-two-oauth-clients-sharing-one-user](mcp-auditor-distinguish-two-oauth-clients-sharing-one-user.md) | Distinguish two OAuth applications sharing one workspace user | spec only |
| [mcp-auditor-recover-bounded-pages-while-new-runs-arrive](mcp-auditor-recover-bounded-pages-while-new-runs-arrive.md) | Reconstruct a bounded audit window while another run arrives | spec only |
| [mcp-bookkeeper-applies-credit-and-reopens-exact-invoice-balance](mcp-bookkeeper-applies-credit-and-reopens-exact-invoice-balance.md) | Gutschrift über einen entfernten MCP-Connector buchen und Saldo erneut lesen | spec only |
| [mcp-clerk-recover-middle-shipment-variance-by-path-and-page](mcp-clerk-recover-middle-shipment-variance-by-path-and-page.md) | Ausgelagerte Sendungsabweichung mit exakter Geschäftsreferenz und Betrag ermitteln | spec only |
| [mcp-connected-session-follows-published-workflow-revisions](mcp-connected-session-follows-published-workflow-revisions.md) | Veröffentlichte Workflow-Revision in derselben MCP-Sitzung sehen und ausführen | spec only |
| [mcp-curator-reconstructs-complete-skill-candidate-queue](mcp-curator-reconstructs-complete-skill-candidate-queue.md) | Vollständige Liste vorgeschlagener Skills über MCP rekonstruieren | spec only |
| [mcp-curator-rename-exact-guide-with-content-and-sibling-retained](mcp-curator-rename-exact-guide-with-content-and-sibling-retained.md) | Rename the selected guide without changing its content or sibling | spec only |
| [mcp-default-scope-cannot-create-authoring-session](mcp-default-scope-cannot-create-authoring-session.md) | Require explicit MCP authoring scope before creating a draft conversation | spec only |
| [mcp-expired-key-cannot-start-another-execution](mcp-expired-key-cannot-start-another-execution.md) | Prevent an expired MCP key from starting another execution | spec only |
| [mcp-maintainer-isolate-failed-run-and-identify-version-step](mcp-maintainer-isolate-failed-run-and-identify-version-step.md) | Isolate a failed execution by workflow, revision and step | spec only |
| [mcp-member-saved-task-to-cockpit-business-answer](mcp-member-saved-task-to-cockpit-business-answer.md) | Gespeicherte MCP-Aufgabe starten und ihre Fachfrage im Cockpit beantworten | spec only |
| [mcp-oauth-member-client-cannot-write-protected-workflow](mcp-oauth-member-client-cannot-write-protected-workflow.md) | Preserve workflow metadata against a role-limited OAuth client | spec only |
| [mcp-operator-enforce-and-retune-effective-caller-deadline](mcp-operator-enforce-and-retune-effective-caller-deadline.md) | Enforce an effective MCP caller deadline and retune the same workflow | spec only |
| [mcp-operator-refresh-expired-oauth-session-without-expanding-scope](mcp-operator-refresh-expired-oauth-session-without-expanding-scope.md) | Refresh an expired OAuth session with its original scope | spec only |
| [mcp-planner-tighten-existing-task-time-budget-without-starting](mcp-planner-tighten-existing-task-time-budget-without-starting.md) | Tighten a saved task time budget before dispatch | spec only |
| [mcp-read-only-client-gets-usable-recovery-after-refused-write](mcp-read-only-client-gets-usable-recovery-after-refused-write.md) | Recover from a refused MCP write using advice available to the same client | spec only |
| [mcp-reviewer-find-produced-receipt-of-exact-run](mcp-reviewer-find-produced-receipt-of-exact-run.md) | Den zum genauen Lauf produzierten CSV-Beleg identifizieren und seinen Inhalt bestätigen | spec only |
| [mcp-schedule-decline-retains-original](mcp-schedule-decline-retains-original.md) | Decline a proposed schedule change and verify it never takes effect | spec only |
| [mcp-workflow-effect-follows-reviewed-authority-window](mcp-workflow-effect-follows-reviewed-authority-window.md) | Keep an MCP-triggered outbound write within its approved window | spec only |
| [member-accept-and-enter-workspace](member-accept-and-enter-workspace.md) | Einladung annehmen und Workspace öffnen | automated |
| [member-chat-automatic-provider-fallback-and-primary-recovery](member-chat-automatic-provider-fallback-and-primary-recovery.md) | Chat bei vorübergehendem Ausfall automatisch fortsetzen | spec only |
| [member-new-task-result-follows-workspace-language-at-save](member-new-task-result-follows-workspace-language-at-save.md) | Read a new task result in the workspace language in effect when it was saved | spec only |
| [member-redeems-replacement-invite-and-persists-first-chat](member-redeems-replacement-invite-and-persists-first-chat.md) | Mit Ersatz-Einladung erstmals beitreten und eigenen Chat speichern | spec only |
| [member-reopen-consumed-invitation](member-reopen-consumed-invitation.md) | Nach verbrauchter Einladung zur Anmeldung zurückkehren | automated |
| [member-temporarily-holds-cockpit-notifications-and-resumes-delivery](member-temporarily-holds-cockpit-notifications-and-resumes-delivery.md) | Cockpit-Benachrichtigungen vorübergehend anhalten und wieder empfangen | spec only |
| [monday-advance-only-selected-item-status](monday-advance-only-selected-item-status.md) | Nur die ausgewählte Versandübergabe auf Ready setzen | automated |
| [monday-create-handoff-work-item](monday-create-handoff-work-item.md) | Eine neue Versandübergabe in der richtigen Board-Gruppe anlegen | automated |
| [monday-route-handoff-to-active-board](monday-route-handoff-to-active-board.md) | Für eine Übergabe das aktive Versandboard auswählen | automated |
| [new-member-inherits-workspace-zone-for-working-hours](new-member-inherits-workspace-zone-for-working-hours.md) | Workspace-Zeitzone bei neuem Mitglied ohne eigene Vorgabe anwenden | automated |
| [new-workflow-schedule-consumes-workspace-timezone](new-workflow-schedule-consumes-workspace-timezone.md) | Neuen Workflow-Zeitplan in der Workspace-Zeitzone speichern | automated |
| [notification-pause-limit-persists-through-indefinite-preset](notification-pause-limit-persists-through-indefinite-preset.md) | Dokumentierte Höchstdauer für die persönliche Benachrichtigungspause prüfen | spec only |
| [notification-settings-keep-attention-visible-during-quiet-hours](notification-settings-keep-attention-visible-during-quiet-hours.md) | Offene Freigabe während Ruhezeit wiederfinden | automated |
| [notification-settings-preserve-fields-on-partial-update](notification-settings-preserve-fields-on-partial-update.md) | Nur Arbeitszeit per HTTP ändern | automated |
| [notification-settings-reject-empty-working-days](notification-settings-reject-empty-working-days.md) | Ungültigen Zeitplan ohne Arbeitstage abweisen | automated |
| [notification-settings-save-cross-midnight-working-hours](notification-settings-save-cross-midnight-working-hours.md) | Arbeitszeiten über Mitternacht speichern | automated |
| [notification-settings-switch-to-daily-and-reopen](notification-settings-switch-to-daily-and-reopen.md) | Tägliche Benachrichtigungszeit in frischen Sitzungen prüfen | automated |
| [notion-editor-approve-unedited-published-recipe](notion-editor-approve-unedited-published-recipe.md) | Unverändertes veröffentlichtes Notion-Rezept zur Ausführung freigeben | automated |
| [notion-editor-configured-create-and-reopen-page](notion-editor-configured-create-and-reopen-page.md) | Notion-Seite einmal anlegen und wieder öffnen | automated |
| [notion-editor-configured-filter-ready-business-rows](notion-editor-configured-filter-ready-business-rows.md) | Redaktionell freigegebene Notion-Zeilen selektieren | automated |
| [notion-editor-configured-find-exact-database](notion-editor-configured-find-exact-database.md) | Richtige Notion-Datenbank unter ähnlichen Treffern finden | automated |
| [notion-editor-configured-read-children-in-provider-order](notion-editor-configured-read-children-in-provider-order.md) | Unmittelbare Notion-Blöcke über mehrere Seiten lesen | automated |
| [notion-editor-configured-reject-and-recover-edit](notion-editor-configured-reject-and-recover-edit.md) | Fehlerhafte Notion-Änderung korrigieren | automated |
| [operations-distinguish-quiet-window-from-missing-execution-telemetry](operations-distinguish-quiet-window-from-missing-execution-telemetry.md) | Ruhigen Betrieb von fehlenden Ausführungsdaten unterscheiden | spec only |
| [operations-reconcile-workflow-status-groups-to-run-ids](operations-reconcile-workflow-status-groups-to-run-ids.md) | Ausführungsfehler dem richtigen Workflow und Berichtsfenster zuordnen | spec only |
| [operator-abort-waiting-job-before-report](operator-abort-waiting-job-before-report.md) | Nur den ausgewählten wartenden Auftrag stoppen | automated |
| [operator-avoids-repeating-a-scheduled-write-after-timeout](operator-avoids-repeating-a-scheduled-write-after-timeout.md) | Schreibeffekt nach Timeout einer geplanten Ausführung nicht wiederholen | spec only |
| [operator-caller-budget-enforce-metered-unit-cap](operator-caller-budget-enforce-metered-unit-cap.md) | Weitere bezahlte Runde derselben Einheit blockieren | automated |
| [operator-caller-budget-hold-and-recover](operator-caller-budget-hold-and-recover.md) | Erschöpften Caller wieder freigeben | automated |
| [operator-caller-budget-replay-preserves-billing-ledger](operator-caller-budget-replay-preserves-billing-ledger.md) | Bereits abgerechneten Caller-Vorgang sicher wieder lesen | automated |
| [operator-change-scheduled-cadence-and-time-zone](operator-change-scheduled-cadence-and-time-zone.md) | Geänderte Zeitplanzone bis zur tatsächlichen Ausführung prüfen | spec only |
| [operator-connects-local-mcp-server-with-sign-in-in-cockpit](operator-connects-local-mcp-server-with-sign-in-in-cockpit.md) | The administrator connects an MCP server running on their own computer in the Cockpit, at localhost, 127.x and [::1], with an API key in a header they name, and it works. | automated |
| [operator-connects-local-services-in-cockpit](operator-connects-local-services-in-cockpit.md) | The administrator connects a service running on their own computer in the Cockpit, at localhost, 127.x and [::1], without sign-in and with an API key, and it works. | automated |
| [operator-copy-correlated-error-and-retry-list](operator-copy-correlated-error-and-retry-list.md) | Korrelierte Fehlerdaten kopieren und Dateiliste wiederherstellen | spec only |
| [operator-correct-job-from-recent-runs](operator-correct-job-from-recent-runs.md) | Fehlgeschlagenen Auftrag mit korrigierter Referenz erneut starten | automated |
| [operator-distinguishes-frequent-schedule-catch-up-from-on-time-runs](operator-distinguishes-frequent-schedule-catch-up-from-on-time-runs.md) | Nach einem Ausfall schnelle Zeitplanläufe im Verlauf nachvollziehen | spec only |
| [operator-edits-input-without-replacing-existing-interval-cadence](operator-edits-input-without-replacing-existing-interval-cadence.md) | Eingabewert ändern und den gespeicherten Intervalltakt behalten | spec only |
| [operator-excludes-local-date-from-interval-schedule](operator-excludes-local-date-from-interval-schedule.md) | Ausgeschlossene Intervalltermine im Zeitplanverlauf nachvollziehen | spec only |
| [operator-finds-unresolved-scheduled-timeout-in-needs-you](operator-finds-unresolved-scheduled-timeout-in-needs-you.md) | Ungelöste Zeitüberschreitung eines geplanten Laufs im Cockpit finden | spec only |
| [operator-inspect-and-cancel-signed-email-approval](operator-inspect-and-cancel-signed-email-approval.md) | Signierte E-Mail-Freigabe prüfen und bewusst abbrechen | spec only |
| [operator-is-refused-plain-http-to-remote-address-in-cockpit](operator-is-refused-plain-http-to-remote-address-in-cockpit.md) | The administrator saves HTTP and HTTPS addresses for Web and MCP connectors in the Cockpit. | automated |
| [operator-keeps-saved-schedule-input-on-unrelated-trigger-revision](operator-keeps-saved-schedule-input-on-unrelated-trigger-revision.md) | Gespeicherte Zeitplaneingabe bei unverändertem Trigger behalten | spec only |
| [operator-keeps-saved-schedule-input-when-changing-trigger-timezone](operator-keeps-saved-schedule-input-when-changing-trigger-timezone.md) | Gespeicherte Eingabe beim Ändern der Trigger-Zeitzone behalten | spec only |
| [operator-move-one-workflow-schedule-preserving-sibling-dispatch](operator-move-one-workflow-schedule-preserving-sibling-dispatch.md) | Moving one workflow schedule displaces its original due time while the unchanged sibling still dispatches there. | automated |
| [operator-paginates-schedule-history-across-equal-due-times](operator-paginates-schedule-history-across-equal-due-times.md) | Alle Zeitplanverlaufseinträge über den dokumentierten Cursor lesen | spec only |
| [operator-pauses-input-held-schedule-before-repair](operator-pauses-input-held-schedule-before-repair.md) | Gehaltenen Zeitplan vor der Eingabekorrektur pausieren | spec only |
| [operator-preserves-date-exclusion-when-editing-schedule-input](operator-preserves-date-exclusion-when-editing-schedule-input.md) | Datumsausnahme beim Ändern eines Zeitplan-Eingabewerts behalten | spec only |
| [operator-reads-next-cron-time-after-calendar-exclusion](operator-reads-next-cron-time-after-calendar-exclusion.md) | Nächsten gültigen Cron-Termin nach einer Datumsausnahme ablesen | spec only |
| [operator-reconciles-merged-schedule-coverage-count](operator-reconciles-merged-schedule-coverage-count.md) | Anzahl zusammengefasster Fälligkeiten mit dem Zeitfenster abgleichen | spec only |
| [operator-recover-one-late-scheduled-run-after-engine-outage](operator-recover-one-late-scheduled-run-after-engine-outage.md) | Einen einzelnen Termin nach einem Engine-Ausfall verspätet nachholen | spec only |
| [operator-repair-schedule-input-after-workflow-revision](operator-repair-schedule-input-after-workflow-revision.md) | A newly required workflow input holds the existing schedule without a failed execution. Adding that input makes the same schedule run. | automated |
| [operator-restore-protected-installation](operator-restore-protected-installation.md) | Geschützte Installation separat wiederherstellen und prüfen | spec only |
| [operator-retains-date-exclusion-over-engine-restart-after-midnight](operator-retains-date-exclusion-over-engine-restart-after-midnight.md) | Datumsausnahme über einen Engine-Neustart nach Mitternacht anwenden | spec only |
| [operator-retries-timed-out-schedule-from-recommended-action](operator-retries-timed-out-schedule-from-recommended-action.md) | Zeitüberschreitung eines geplanten Laufs aus der Laufansicht erneut versuchen | spec only |
| [operator-rotate-scoped-cli-mcp-key](operator-rotate-scoped-cli-mcp-key.md) | Scoped Schlüssel über CLI und MCP rotieren | spec only |
| [operator-schedule-auto-pause-after-repeated-failure](operator-schedule-auto-pause-after-repeated-failure.md) | Zeitplan nach Fehlerstreak pausieren und kontrolliert wieder aufnehmen | spec only |
| [operator-schedule-hold-expired-authority](operator-schedule-hold-expired-authority.md) | Zeitplan bei abgelaufener Freigabe halten | spec only |
| [operator-schedule-real-execution-pause-resume](operator-schedule-real-execution-pause-resume.md) | Control actual scheduled executions across a pause and resume and verify missed times produce one catch-up execution | spec only |
| [operator-scheduled-success-clears-failure-streak](operator-scheduled-success-clears-failure-streak.md) | Die Fehlerzählung nach einem erfolgreichen Termin neu beginnen | spec only |
| [operator-scheduler-distinguishes-different-failure-causes](operator-scheduler-distinguishes-different-failure-causes.md) | Zeitplan soll bei einem Wechsel der Fehlerursache ohne Backoff weiterlaufen | spec only |
| [operator-signs-in-to-local-mcp-server-with-oauth-in-cockpit](operator-signs-in-to-local-mcp-server-with-oauth-in-cockpit.md) | The administrator connects an MCP server running on their own computer in the Cockpit, at localhost, 127.x and [::1], signs in once at its local authorization server, and SubKit keeps the sign-in alive on its own. | automated |
| [operator-stop-scheduled-dispatch-after-reservation](operator-stop-scheduled-dispatch-after-reservation.md) | Geplanten Versand nach der Reservierung stoppen und den Plan weiterlaufen lassen | spec only |
| [operator-understands-localized-calendar-exception-in-schedule-history](operator-understands-localized-calendar-exception-in-schedule-history.md) | Kalenderausnahme und pünktlichen Kontrolllauf im deutschen Verlauf unterscheiden | spec only |
| [owner-inspect-target-role](owner-inspect-target-role.md) | Zielperson und Rolle einer Einladung prüfen | automated |
| [owner-withdraw-unused-invitation](owner-withdraw-unused-invitation.md) | Unbenutzte Einladung zurückziehen | automated |
| [package-exporter-keeps-unrelated-category-out-of-transfer](package-exporter-keeps-unrelated-category-out-of-transfer.md) | Nur die gewählte Dateikategorie übertragen | spec only |
| [package-portable-parent-executes-target-local-child](package-portable-parent-executes-target-local-child.md) | Verknüpften Workflow samt Kind und Connector getrennt im Ziel betreiben | spec only |
| [package-reject-stale-preview-after-target-change](package-reject-stale-preview-after-target-change.md) | Einen veralteten Paketplan nach einer parallelen Zieländerung abweisen | spec only |
| [package-workflow-credential-and-approval-separation](package-workflow-credential-and-approval-separation.md) | Workflow-Paket ohne Zugang und Freigabe an anderen Workspace übergeben | spec only |
| [package-workflow-rebind-and-run-after-review](package-workflow-rebind-and-run-after-review.md) | Importierten Workflow mit eigenem Zugang freigeben und im Ziel ausführen | spec only |
| [pair-requester-cannot-approve-in-second-session](pair-requester-cannot-approve-in-second-session.md) | Zustimmung derselben Person aus einer zweiten Sitzung abweisen | spec only |
| [pair-reviewer-cannot-approve-after-window-expiry](pair-reviewer-cannot-approve-after-window-expiry.md) | Paar-Freigabe nach Ablauf der geprüften Frist zurückweisen | spec only |
| [payout-allocate-partials-and-isolate-overpayment](payout-allocate-partials-and-isolate-overpayment.md) | Auszahlungen je Rechnung zuordnen und Überzahlung aussteuern | automated |
| [payroll-reconcile-shifts-ending-in-dst-overlap](payroll-reconcile-shifts-ending-in-dst-overlap.md) | Arbeitszeit und Bruttolohn bei doppelter Ortszeit bestimmen | automated |
| [payroll-rounding-policy-delivery](payroll-rounding-policy-delivery.md) | Lohnabrechnungsbeleg mit gewählter Rundungsregel abstimmen und übergeben | spec only |
| [persist-unambiguous-once-times-across-dst](persist-unambiguous-once-times-across-dst.md) | Einmalige Aufgabentermine über Zeitumstellungen speichern | spec only |
| [person-files-problem-report-only-from-browser-session](person-files-problem-report-only-from-browser-session.md) | A problem report reaches the workspace inbox only when the person files it signed in in the browser; a script with the person's API key or a system account cannot file one in their name. | automated |
| [persona-first-cockpit](persona-first-cockpit.md) | Orient in Cockpit in English on desktop and German on mobile | automated |
| [persona-human-reviewer](persona-human-reviewer.md) | Decline one proposal and separately approve the same synthetic write for one run | automated |
| [persona-observer](persona-observer.md) | Read the outcome of a completed workflow in Cockpit | automated |
| [persona-returning-operator](persona-returning-operator.md) | Recover the correct saved draft after starting a fresh browser session | spec only |
| [personal-profile-retains-unicode-display-name-after-fresh-login](personal-profile-retains-unicode-display-name-after-fresh-login.md) | Reopen a Unicode display name in a fresh personal profile | spec only |
| [personal-settings-clear-zone-and-resume-workspace-inheritance](personal-settings-clear-zone-and-resume-workspace-inheritance.md) | Restore inherited time zone after clearing a personal override | spec only |
| [post-rounded-line-item-vat](post-rounded-line-item-vat.md) | MwSt.-Registereintrag mit offengelegter Einzelrundung erfassen | spec only |
| [postgres-atomic-transfer-literal-followup-parameter](postgres-atomic-transfer-literal-followup-parameter.md) | Eine Umbuchung aus Soll und Haben gemeinsam ausführen | automated |
| [postgres-count-actual-relation-rows](postgres-count-actual-relation-rows.md) | Tatsächlichen Tabellenbestand für einen Mengenabgleich ermitteln | automated |
| [postgres-exactly-one-mismatch-commits](postgres-exactly-one-mismatch-commits.md) | Bei mehrdeutiger Bestellung keine Statusänderung buchen | automated |
| [postgres-export-ordered-ledger](postgres-export-ordered-ledger.md) | Vollständiges Ledger als sortiertes JSON exportieren | automated |
| [postgres-select-latest-sales-event-identities](postgres-select-latest-sales-event-identities.md) | Die drei jüngsten Verkäufe für die Nachverfolgung identifizieren | automated |
| [prepare-escaped-html-customer-notification](prepare-escaped-html-customer-notification.md) | Escape-korrekte HTML-Kundenvorschau öffnen | spec only |
| [preview-repeating-local-time-across-dst](preview-repeating-local-time-across-dst.md) | Tägliche Aufgabenvorschau über Zeitumstellungen prüfen | spec only |
| [price-watch-buyer-receives-only-meaningful-price-change-email](price-watch-buyer-receives-only-meaningful-price-change-email.md) | Receive a meaningful email for each observed change on a monitored price page without duplicate alerts for unchanged prices. | spec only |
| [product-caller-reopen-own-execution-without-peer-access](product-caller-reopen-own-execution-without-peer-access.md) | Reopen a saved app result while keeping the other caller’s run private | spec only |
| [product-caller-retains-bound-environment-against-client-override](product-caller-retains-bound-environment-against-client-override.md) | Keep a custom app run in the configured product environment | spec only |
| [recover-unsupported-attachment-without-changing-drafts](recover-unsupported-attachment-without-changing-drafts.md) | Nach abgelehntem Anhang mit gültigem Format fortfahren | automated |
| [recovered-member-run-approved-parent-with-restored-document](recovered-member-run-approved-parent-with-restored-document.md) | Wiederhergestelltes Betriebsdokument im freigegebenen Workflow verarbeiten | spec only |
| [recovered-paused-schedule-stays-inert-across-real-due-minute](recovered-paused-schedule-stays-inert-across-real-due-minute.md) | Pausierten Zeitplan über einen echten Fälligkeitstermin wiederherstellen | spec only |
| [reject-duplicate-inventory-before-publishing-reconciled-report](reject-duplicate-inventory-before-publishing-reconciled-report.md) | Doppelte Bestands-ID ohne Teilbericht ablehnen | spec only |
| [reject-invalid-supplier-order-and-record-corrected-resubmission](reject-invalid-supplier-order-and-record-corrected-resubmission.md) | Ungültige Lieferantenbestellung ablehnen und korrigiert erfassen | spec only |
| [report-reader-confidential-success-suppressed](report-reader-confidential-success-suppressed.md) | Vertraulichen Lauf erfolgreich abschließen ohne Bericht zu speichern | spec only |
| [report-reader-declared-versus-fallback](report-reader-declared-versus-fallback.md) | Fallback-Bericht nach erneuter Öffnung lesen | spec only |
| [report-reader-follow-redacted-source-link](report-reader-follow-redacted-source-link.md) | Einen Quellenlink aus einem erneut geöffneten Workflow-Ergebnis aufrufen | spec only |
| [result-reader-failed-retry-keeps-only-prior-success-report](result-reader-failed-retry-keeps-only-prior-success-report.md) | Nach einem fehlgeschlagenen Wiederholungslauf nur den früheren Erfolgsbericht lesen | spec only |
| [retain-date-only-contract-renewal-through-leap-day](retain-date-only-contract-renewal-through-leap-day.md) | Vertragsverlängerung als Datum über den Schalttag bewahren | spec only |
| [reusable-orders-published-recipe-preserves-request-body](reusable-orders-published-recipe-preserves-request-body.md) | Veröffentlichtes CallStep-Rezept überträgt den Issue-Inhalt | automated |
| [review-pending-work-across-actual-overnight-end](review-pending-work-across-actual-overnight-end.md) | Offene Freigabe am realen Ende der Nachtarbeitszeit prüfen | spec only |
| [reviewer-publish-and-run-correct-similar-draft](reviewer-publish-and-run-correct-similar-draft.md) | Den richtigen ähnlich benannten Entwurf freigeben und starten | spec only |
| [reviewer-reopen-scope-after-creator-target-edit](reviewer-reopen-scope-after-creator-target-edit.md) | Geänderten Zugriffsumfang eines fremden Entwurfs prüfen | spec only |
| [reviewer-stage-version-without-run-permission](reviewer-stage-version-without-run-permission.md) | Eine Version ohne Ausführungsgenehmigung übernehmen | spec only |
| [runbook-contents-target-and-order](runbook-contents-target-and-order.md) | Im Inhaltsverzeichnis des Wissens-Runbooks zur richtigen Überschrift springen | automated |
| [runbook-copy-exact-markdown](runbook-copy-exact-markdown.md) | Originales Runbook-Markdown bytegenau kopieren | automated |
| [s3-replace-one-draft-preserving-sibling](s3-replace-one-draft-preserving-sibling.md) | Genau einen Arbeitsentwurf ersetzen | automated |
| [s3-retain-sibling-while-removing-outdated-key](s3-retain-sibling-while-removing-outdated-key.md) | Genau eine abgelaufene Datei aus dem Archiv entfernen | automated |
| [s3-select-prefix-and-read-exact-unicode](s3-select-prefix-and-read-exact-unicode.md) | Gezielt den richtigen Bericht lesen | automated |
| [saved-approval-delegate-loses-eligibility-after-admin-demotion](saved-approval-delegate-loses-eligibility-after-admin-demotion.md) | Offene Freigabe nach Rollenverlust an die anfragende Person zurückgeben | spec only |
| [scheduler-exclude-calendar-date-and-resume-with-accurate-history](scheduler-exclude-calendar-date-and-resume-with-accurate-history.md) | Kalenderausnahme entfernen und eindeutige Scheduler-Historie lesen | automated |
| [scheduler-review-and-confirm-authority-renewal-before-expiry](scheduler-review-and-confirm-authority-renewal-before-expiry.md) | Zeitplan-Freigabe vor Ablauf bewusst erneuern | spec only |
| [scheduler-route-active-failure-by-workspace-inbox-rule](scheduler-route-active-failure-by-workspace-inbox-rule.md) | Fehler eines aktiven Zeitplans über die Workspace-Inbox-Regel steuern | spec only |
| [self-hosted-bootstrap-provision-owner-once](self-hosted-bootstrap-provision-owner-once.md) | Self-hosted-Workspace und Eigentümer einmalig initialisieren | spec only |
| [self-hosted-operator-recover-original-db-volume-after-password-mismatch](self-hosted-operator-recover-original-db-volume-after-password-mismatch.md) | Zugriff auf vorhandenen Workspace nach Datenbankpasswort-Mismatch wiederherstellen | spec only |
| [self-hosted-owner-chat-recover-after-provider-switch](self-hosted-owner-chat-recover-after-provider-switch.md) | Ersten Eigentümerchat nach Anbieterwechsel und abgewiesener Anmeldung fortsetzen | spec only |
| [sendgrid-find-registration-confirmation-template](sendgrid-find-registration-confirmation-template.md) | Registrierungsbestätigung unter dynamischen SendGrid-Vorlagen finden | spec only |
| [sendgrid-reconcile-bounce-before-choosing-recipient](sendgrid-reconcile-bounce-before-choosing-recipient.md) | Read the bounce suppressions, identify the exact retired recipient and leave the mail receiver unchanged. | spec only |
| [sendgrid-render-personalized-registration-confirmation](sendgrid-render-personalized-registration-confirmation.md) | Registrierungsbestätigung aus dynamischer Vorlage personalisieren | spec only |
| [sendgrid-reopen-active-order-template-and-deliver-one](sendgrid-reopen-active-order-template-and-deliver-one.md) | Distinguish near-name templates, reopen the exact active version and submit one template mail for the owned recipient. | spec only |
| [setup-pair-choice-hidden-before-second-approver-joins](setup-pair-choice-hidden-before-second-approver-joins.md) | Zweite prüfende Person in Setup einladen | automated |
| [setup-personal-me-preserves-existing-workspace-pair-policy](setup-personal-me-preserves-existing-workspace-pair-policy.md) | Persönliche Auswahl ändern und Zwei-Personen-Prüfung beibehalten | automated |
| [shopify-fulfillment-select-open-orders](shopify-fulfillment-select-open-orders.md) | Nur tatsächlich offene Bestellungen für die Abwicklung auswählen | automated |
| [shopify-identify-correct-store](shopify-identify-correct-store.md) | Ähnlich benannte Shopify-Shops eindeutig unterscheiden | automated |
| [shopify-reconcile-product-variant-identities](shopify-reconcile-product-variant-identities.md) | Produkt- und Variantenkennungen im Shopify-Katalog abgleichen | automated |
| [signed-out-feedback-first-run-refusal-keeps-draft-and-back](signed-out-feedback-first-run-refusal-keeps-draft-and-back.md) | Entwurf nach Erststart-Ablehnung behalten und zur Anmeldung zurückkehren | spec only |
| [signed-out-feedback-reaches-operator-with-original-screenshot](signed-out-feedback-reaches-operator-with-original-screenshot.md) | Ohne Anmeldung Feedback mit Original-Screenshot an Operator übergeben | spec only |
| [signed-out-feedback-support-discards-and-reopens](signed-out-feedback-support-discards-and-reopens.md) | Erledigte anonyme Meldung mit Anhang ablegen und wieder öffnen | spec only |
| [skill-bulk-accept-only-selected-candidates](skill-bulk-accept-only-selected-candidates.md) | Nur ausgewählte Skill-Vorschläge gesammelt annehmen | automated |
| [skill-bulk-discard-selected-and-suppress-repeated-signal](skill-bulk-discard-selected-and-suppress-repeated-signal.md) | Nur ausgewählte Skill-Vorschläge gesammelt verwerfen | automated |
| [skill-candidate-accept-runtime-generated-proposal](skill-candidate-accept-runtime-generated-proposal.md) | Aus realer Connector-Prüfung entstandenen Skill-Kandidaten übernehmen | spec only |
| [skill-candidate-discard-runtime-generated-proposal](skill-candidate-discard-runtime-generated-proposal.md) | Aus realer Connector-Prüfung entstandenen Skill-Kandidaten verwerfen | spec only |
| [skill-library-archive-and-restore-reviewed-snapshot](skill-library-archive-and-restore-reviewed-snapshot.md) | Archivierten Skill aus geprüfter Fassung wiederherstellen | automated |
| [skill-library-author-manual-and-brief-member](skill-library-author-manual-and-brief-member.md) | Manuellen Skill über die Bibliothek an ein Mitglied übergeben | automated |
| [skill-library-edit-compare-and-brief-revision](skill-library-edit-compare-and-brief-revision.md) | Direkt bearbeiteten Skill und Vorversion vergleichen | automated |
| [skill-library-history-accurately-flags-archived-head-and-restore](skill-library-history-accurately-flags-archived-head-and-restore.md) | Archivierten Versionskopf und gültige Wiederherstellung erkennen | automated |
| [skill-usage-reopen-chat-created-by-explicit-mention](skill-usage-reopen-chat-created-by-explicit-mention.md) | Gezielt per @ erwähnten Skill im gespeicherten Chat wiederfinden | spec only |
| [skill-usage-reopen-chat-that-loaded-connector-scoped-guide](skill-usage-reopen-chat-that-loaded-connector-scoped-guide.md) | Den Chat über Usage öffnen, in dem der Assistent den Skill geladen hat | automated |
| [slack-operator-onboard-exact-new-channel](slack-operator-onboard-exact-new-channel.md) | Onboard the selected teammate into the newly created Slack channel | spec only |
| [slack-operator-read-history-of-exact-channel](slack-operator-read-history-of-exact-channel.md) | Retrieve history for the intended Slack channel among similarly named channels | spec only |
| [solution-invoice-gmail-drive-nightly-approval](solution-invoice-gmail-drive-nightly-approval.md) | Enable nightly filing of Gmail invoice attachments into the selected Drive folder from the shipped solution | spec only |
| [solution-payment-grants-access-fulfills-signed-paid-checkout](solution-payment-grants-access-fulfills-signed-paid-checkout.md) | Fulfill a signed paid checkout with the buyer’s exact entitlement and one welcome message | spec only |
| [solution-remove-workflow-preserving-unrelated-resources](solution-remove-workflow-preserving-unrelated-resources.md) | Installierten Alert-Workflow gezielt entfernen | automated |
| [solution-route-only-important-event](solution-route-only-important-event.md) | Installierte Alert-Lösung ohne Vorschau-Schreibzugriff prüfen und nur Fehler zustellen | automated |
| [solution-switch-routing-and-recover-previous-policy](solution-switch-routing-and-recover-previous-policy.md) | Alert-Routing nach Freigabe ändern und frühere Route wiederherstellen | automated |
| [sqs-operator-dispatch-using-saved-sigv4-connector](sqs-operator-dispatch-using-saved-sigv4-connector.md) | Einen Auftrag einmalig in die gewählte SQS-Warteschlange einstellen | spec only |
| [square-create-customer-record](square-create-customer-record.md) | Genau einen neuen Kundendatensatz anlegen | spec only |
| [square-find-location-order](square-find-location-order.md) | Bestellung für den ausgewählten Standort abrufen | spec only |
| [square-find-location-staff](square-find-location-staff.md) | Nur Personal des gewählten Standorts abrufen | spec only |
| [square-reconcile-location-sales](square-reconcile-location-sales.md) | Umsätze den richtigen Square-Standorten zuordnen | spec only |
| [square-reconcile-location-stock](square-reconcile-location-stock.md) | Artikelvariante und Bestände je Standort abgleichen | spec only |
| [square-refund-intended-payment](square-refund-intended-payment.md) | Genau die ausgewählte Zahlung teilweise erstatten | spec only |
| [square-resolve-customer-identity](square-resolve-customer-identity.md) | Kunden unter doppelten Nachnamen eindeutig wählen | spec only |
| [stripe-incremental-charge-watermark-no-reexport](stripe-incremental-charge-watermark-no-reexport.md) | Export new Stripe charges once, incrementally | automated |
| [stripe-reconcile-available-and-pending-balance](stripe-reconcile-available-and-pending-balance.md) | Reconcile available and pending Stripe balances completely | automated |
| [stripe-retry-customer-creation-once](stripe-retry-customer-creation-once.md) | Create exactly one Stripe customer when the released recipe is retried | automated |
| [subscription-deliver-finished-connector-signin-outcome](subscription-deliver-finished-connector-signin-outcome.md) | Receive completed connector sign-in outcomes at a subscribed integration | automated |
| [supplier-tracking-link-retains-repeated-unicode-filters](supplier-tracking-link-retains-repeated-unicode-filters.md) | Tracking-Link mit beiden Unicode-Filtern teilen | spec only |
| [system-account-is-refused-personal-setup-and-approval-rules](system-account-is-refused-personal-setup-and-approval-rules.md) | An integration running as a system account can neither read nor change anyone's setup choices or approval rules, while the person keeps theirs. | automated |
| [task-admin-stop-other-owners-pending-decision-before-checkpoint](task-admin-stop-other-owners-pending-decision-before-checkpoint.md) | Stop a member’s run before its pending dispatch decision can reach the checkpoint | spec only |
| [task-auditor-distinguishes-scheduler-owner-and-admin-approver](task-auditor-distinguishes-scheduler-owner-and-admin-approver.md) | Fälligen Aufgabenlauf im Audit nach Scheduler, Inhaber und Freigabe zuordnen | spec only |
| [task-cli-distinguishes-budget-wait-from-answer-needed](task-cli-distinguishes-budget-wait-from-answer-needed.md) | Bei einem Aufgabenlauf mit erschöpftem Monatsbudget die passende Handlungsanweisung sehen | spec only |
| [task-cockpit-does-not-silently-change-nonexistent-local-start-time](task-cockpit-does-not-silently-change-nonexistent-local-start-time.md) | Einen nicht existierenden Termin beim Berliner Sommerzeitwechsel sicher behandeln | spec only |
| [task-cockpit-run-history-access-beyond-first-page](task-cockpit-run-history-access-beyond-first-page.md) | Den ältesten Aufgabenlauf über die erste Historienseite hinaus öffnen | spec only |
| [task-composer-stop-keeps-run-resumable](task-composer-stop-keeps-run-resumable.md) | Lauf nach Unterbrechen der Modellrunde fortsetzen | spec only |
| [task-confirm-newer-scheduled-result-preserves-older-review](task-confirm-newer-scheduled-result-preserves-older-review.md) | Neueres geplantes Ergebnis bestätigen und ältere offene Prüfung derselben Einrichtung mitschließen | spec only |
| [task-criterion-openapi-length-counts-unicode-characters](task-criterion-openapi-length-counts-unicode-characters.md) | Task-Datei am Zeichengrenzwert in CLI und HTTP speichern | spec only |
| [task-daily-due-run-proceeds-with-previous-result-unresolved](task-daily-due-run-proceeds-with-previous-result-unresolved.md) | Täglichen Aufgabenlauf trotz offener früherer Prüfung ausführen | automated |
| [task-due-start-waits-for-open-run-and-catches-up-after-stop](task-due-start-waits-for-open-run-and-catches-up-after-stop.md) | Fälligen Aufgabentermin hinter einem offenen Lauf halten und einmal nachholen | spec only |
| [task-edit-preserves-cosmetic-grant-and-replaces-material-run](task-edit-preserves-cosmetic-grant-and-replaces-material-run.md) | Dauerfreigabe nur nach inhaltlicher Änderung neu beurteilen | spec only |
| [task-historical-result-rework-is-blocked-by-newer-open-run](task-historical-result-rework-is-blocked-by-newer-open-run.md) | Älteres Ergebnis während eines neueren offenen Aufgabenlaufs vor Nacharbeit schützen | spec only |
| [task-human-review-confirm-result](task-human-review-confirm-result.md) | Aufgabenergebnis als separater Prüfer bestätigen | automated |
| [task-interrupted-model-round-remains-actionable-after-engine-restart](task-interrupted-model-round-remains-actionable-after-engine-restart.md) | Unterbrochenen Aufgabenlauf nach echtem überwachten Engine-Neustart weiterbearbeiten | spec only |
| [task-model-cannot-substitute-a-result-confirmation-question](task-model-cannot-substitute-a-result-confirmation-question.md) | Verfrühte Rückfrage zur Ergebnisfreigabe abweisen, auch wenn sie umformuliert wurde | spec only |
| [task-note-only-edits-do-not-reset-no-progress-stall](task-note-only-edits-do-not-reset-no-progress-stall.md) | Zwei Änderungen ausschließlich an Plannotizen als ausbleibenden Fortschritt behandeln | spec only |
| [task-once-held-permission-allow-triggers-original-occurrence](task-once-held-permission-allow-triggers-original-occurrence.md) | Wegen fehlender Freigabe gehaltenen Auftrag nachträglich zulassen | spec only |
| [task-once-resume-after-due-retains-standing-grant](task-once-resume-after-due-retains-standing-grant.md) | Pausierten einmaligen Aufgabentermin mit bestehender Freigabe nachholen | spec only |
| [task-operator-abort-and-restart](task-operator-abort-and-restart.md) | Aufgabenlauf abbrechen und neu starten | automated |
| [task-owner-deactivation-reinvite-and-explicit-schedule-reapproval](task-owner-deactivation-reinvite-and-explicit-schedule-reapproval.md) | Zeitplan einer Aufgabe nach Deaktivierung und Rückkehr des Eigentümers ausdrücklich wieder freigeben | spec only |
| [task-owner-rejects-too-close-start-times-without-changing-schedule](task-owner-rejects-too-close-start-times-without-changing-schedule.md) | Jeden zu geringen Abstand im Aufgabenzeitplan beim Speichern zurückweisen | spec only |
| [task-owner-resume-paused-pending-decision-in-fresh-session](task-owner-resume-paused-pending-decision-in-fresh-session.md) | Resume the same pending dispatch decision after pausing and signing in again | spec only |
| [task-owner-withdraw-live-task-retain-history](task-owner-withdraw-live-task-retain-history.md) | Laufende Aufgabe zurückziehen und Historie bewahren | automated |
| [task-planner-discard-unsaved-edit](task-planner-discard-unsaved-edit.md) | Aufgabenänderung verwerfen | automated |
| [task-planner-save-revised-completion-criterion](task-planner-save-revised-completion-criterion.md) | Abschlusskriterium eines Aufgabenplans ändern | automated |
| [task-provider-rework-corrects-rejected-field](task-provider-rework-corrects-rejected-field.md) | Abgewiesenes SKU-Feld im selben Aufgabenlauf korrigieren | spec only |
| [task-reviewer-decline-held-business-write](task-reviewer-decline-held-business-write.md) | Angehaltenen Task-Schreibvorgang ablehnen | automated |
| [task-reviewer-permit-held-business-write](task-reviewer-permit-held-business-write.md) | Angehaltenen Task-Schreibvorgang einmal ausführen | automated |
| [task-reviewer-return-result-and-reopen-revision](task-reviewer-return-result-and-reopen-revision.md) | Aufgabenergebnis zur Nacharbeit zurückgeben und neue Version vergleichen | automated |
| [task-round-limit-retry-after-exhaustion-without-result](task-round-limit-retry-after-exhaustion-without-result.md) | Aufgabenlauf nach erschöpftem Rundenlimit erneut starten | automated |
| [task-round-limit-review-result-on-last-turn](task-round-limit-review-result-on-last-turn.md) | Ergebnis aus der letzten erlaubten Aufgabenrunde prüfen | automated |
| [task-run-audit-does-not-expose-goal-text-or-owner-answer](task-run-audit-does-not-expose-goal-text-or-owner-answer.md) | Zieltext und echte Antwort aus dem Audit eines Aufgabenlaufs heraushalten | spec only |
| [task-schedule-history-open-run-action-missing](task-schedule-history-open-run-action-missing.md) | Aus der geplanten Aufgabenhistorie den verknüpften Lauf öffnen | automated |
| [task-standalone-workflow-approval-survives-one-of-two-task-grant-revocations](task-standalone-workflow-approval-survives-one-of-two-task-grant-revocations.md) | Gemeinsame Workflow-Freigabe nach dem Widerruf zweier Aufgabenberechtigungen prüfen | spec only |
| [task-standing-permission-rejects-api-key-without-releasing-due-start](task-standing-permission-rejects-api-key-without-releasing-due-start.md) | Dauerfreigabe gegen API-Key absichern und fälligen Aufgabenlauf aus dem Cockpit freigeben | spec only |
| [task-throttle-wakes-original-run-without-replay](task-throttle-wakes-original-run-without-replay.md) | Aufgabenlauf nach vorübergehendem Anbieterlimit fortsetzen | spec only |
| [transactional-outbox-rejects-stale-recipient-on-next-queue-entry](transactional-outbox-rejects-stale-recipient-on-next-queue-entry.md) | Versand stoppen, wenn der MIME-Empfänger zum vorigen Warteschlangeneintrag gehört | spec only |
| [twilio-finance-reconcile-balance-currency](twilio-finance-reconcile-balance-currency.md) | Kontostand mit Dezimalbetrag und Währung abgleichen | automated |
| [twilio-send-one-unicode-reminder](twilio-send-one-unicode-reminder.md) | Einzelne Unicode-Erinnerung mit unverändertem Ziel und Text senden | automated |
| [twilio-support-read-specific-delivery](twilio-support-read-specific-delivery.md) | Konkrete Supportzustellung anhand ihrer SID prüfen | automated |
| [usage-accounting-consumer-read-selected-csv](usage-accounting-consumer-read-selected-csv.md) | Gefilterten Verbrauch als unabhängiger CSV-Verbraucher lesen | automated |
| [usage-cancel-csv-export-before-confirming](usage-cancel-csv-export-before-confirming.md) | Cancel a Usage CSV export and export after reopening | spec only |
| [usage-discard-unsaved-model-price-and-reopen](usage-discard-unsaved-model-price-and-reopen.md) | Discard an unsaved model price and reopen the editor | spec only |
| [usage-disclose-unpriced-model](usage-disclose-unpriced-model.md) | Unbepreiste Nutzung als solche erkennen | automated |
| [usage-keep-current-month-budget-independent-of-selected-report-window](usage-keep-current-month-budget-independent-of-selected-report-window.md) | Aktuelles Monatsbudget bei einem engeren Berichtsfenster richtig interpretieren | spec only |
| [usage-preserve-disjoint-model-prices-from-overlapping-cockpit-edits](usage-preserve-disjoint-model-prices-from-overlapping-cockpit-edits.md) | Keep both model prices when Cockpit administrators edit different models | spec only |
| [usage-reconcile-automatic-and-named-person-cost](usage-reconcile-automatic-and-named-person-cost.md) | Reconcile automatic and named person costs | spec only |
| [usage-reconcile-model-groups-and-run-detail](usage-reconcile-model-groups-and-run-detail.md) | Modellgruppen gegen einzelne Laufdetails prüfen | automated |
| [usage-reconcile-workflow-and-workspace](usage-reconcile-workflow-and-workspace.md) | Workflow-Verbrauch mit gesamtem Workspace abgleichen | automated |
| [usage-refresh-open-history-after-rate-save](usage-refresh-open-history-after-rate-save.md) | Offene Kostenhistorie nach Tarifkorrektur abgleichen | automated |
| [usage-separate-human-directed-task-rounds-from-bound-workflow-model-cost](usage-separate-human-directed-task-rounds-from-bound-workflow-model-cost.md) | Eigene Aufgabenrunden und Modellkosten des gebundenen Workflows getrennt budgetieren | spec only |
| [vault-hold-secret-until-approved](vault-hold-secret-until-approved.md) | Vault-gestützte Anfrage erst nach Freigabe zustellen | spec only |
| [vault-member-cannot-replace-workspace-secret](vault-member-cannot-replace-workspace-secret.md) | Gemeinsam verwendetes Secret vor Änderungen durch Mitglieder schützen | spec only |
| [vault-own-crm-renewal-list](vault-own-crm-renewal-list.md) | Eigene CRM-Verlängerungen mit demselben Workflow abrufen | automated |
| [vault-rotate-connector-credential-reuse-approved-workflow](vault-rotate-connector-credential-reuse-approved-workflow.md) | Vault-Zugang am Connector ersetzen und denselben freigegebenen Workflow weiterverwenden | spec only |
| [vault-secret-deletion-stops-dependent-run](vault-secret-deletion-stops-dependent-run.md) | Diagnose a deleted Vault handle before a dependent request is sent | automated |
| [vault-secret-empty-replacement-keeps-version](vault-secret-empty-replacement-keeps-version.md) | Reject an empty replacement while keeping the existing Vault handle usable | automated |
| [vault-secret-readd-recovers-normal-configuration](vault-secret-readd-recovers-normal-configuration.md) | Restore a removed Vault handle so the original approved workflow can run again | automated |
| [vault-workspace-reveal-role-change](vault-workspace-reveal-role-change.md) | Reveal-Recht für Workspace-Secrets nach einer Herabstufung entziehen | spec only |
| [vault-workspace-stockroom-dispatch-totals](vault-workspace-stockroom-dispatch-totals.md) | Mit demselben Workspace-Handle korrekte Versandmengen je Umgebung lesen | automated |
| [vercel-operator-investigate-failed-deployment-by-id](vercel-operator-investigate-failed-deployment-by-id.md) | Open the stable deployment ID and verify the persisted failure status and reason in a fresh Cockpit view. | spec only |
| [vercel-operator-select-latest-healthy-production](vercel-operator-select-latest-healthy-production.md) | Choose the named project and identify its latest healthy production deployment despite newer preview and failed production deployments. | spec only |
| [warehouse-ingest-fulfillment-manifest-and-assign-lanes](warehouse-ingest-fulfillment-manifest-and-assign-lanes.md) | Lieferaufträge den richtigen Verladestellen zuordnen | automated |
| [weekly-run-digest-approve-fixed-recipient-after-held-preparation](weekly-run-digest-approve-fixed-recipient-after-held-preparation.md) | Prepare the stock weekly operations digest and approve its observed sender and recipient for one run. | spec only |
| [weekly-run-digest-review-replacement-recipient-with-separate-approval](weekly-run-digest-review-replacement-recipient-with-separate-approval.md) | Review a new scheduled digest recipient while preserving the original grant’s scope. | spec only |
| [workflow-author-cancel-unsaved-step-edit](workflow-author-cancel-unsaved-step-edit.md) | Ungespeicherten Workflow-Schritt verwerfen | automated |
| [workflow-author-follow-transform-help-read-prior-output](workflow-author-follow-transform-help-read-prior-output.md) | Laut Transform-Hilfe das Ergebnis des vorherigen Schritts verwenden | automated |
| [workflow-author-persist-branch-and-preview-both-paths](workflow-author-persist-branch-and-preview-both-paths.md) | Bedingte Workflow-Verzweigung speichern und prüfen | automated |
| [workflow-expiring-approval-notice-same-day-deadline](workflow-expiring-approval-notice-same-day-deadline.md) | Ablaufwarnung für eine noch heute endende Freigabe lesen | automated |
| [workflow-history-attribute-local-transform-failure](workflow-history-attribute-local-transform-failure.md) | Lokalen Code-Fehler im Lauf korrekt einordnen | automated |
| [workflow-history-find-run-with-persistent-filters](workflow-history-find-run-with-persistent-filters.md) | Gesuchten Lauf in gefilterter Historie wiederfinden | automated |
| [workflow-history-inspect-prior-output-and-failing-step](workflow-history-inspect-prior-output-and-failing-step.md) | Teilergebnis einer fehlgeschlagenen Ausführung prüfen | automated |
| [workflow-history-refuse-rerun-after-archive](workflow-history-refuse-rerun-after-archive.md) | Rerun nach Workflow-Archivierung zurückweisen und Originallauf erhalten | spec only |
| [workflow-history-rerun-preserves-lineage-and-original](workflow-history-rerun-preserves-lineage-and-original.md) | Workflow-Ausführung erneut starten und Original bewahren | automated |
| [workflow-history-review-unsafe-rerun-without-duplicate-delivery](workflow-history-review-unsafe-rerun-without-duplicate-delivery.md) | Schreibenden Workflow erneut prüfen, ohne die Zustellung zu wiederholen | spec only |
| [workflow-operator-control-inbound-webhook-delivery](workflow-operator-control-inbound-webhook-delivery.md) | Webhook-Ereignis einmalig verarbeiten und Zustellung wieder aktivieren | spec only |
| [workflow-repair-apply-only-selected-change-after-reopen](workflow-repair-apply-only-selected-change-after-reopen.md) | Nach Wiederöffnen nur gewählte Reparaturen in den Workflow-Entwurf übernehmen | spec only |
| [workflow-restore-prior-definition-as-new-executable-version](workflow-restore-prior-definition-as-new-executable-version.md) | Frühere Workflow-Definition als neue ausführbare Version wiederherstellen | spec only |
| [workflow-first-approval-opens-in-production-for-both-personal-defaults](workflow-first-approval-opens-in-production-for-both-personal-defaults.md) | Review the first approval of a new draft in Production | automated |
| [workflow-review-retain-approval-after-effect-narrowing](workflow-review-retain-approval-after-effect-narrowing.md) | Workflow-Freigabe nach Entfernen eines externen Effekts weiterverwenden | spec only |
| [workflow-schedule-history-coalesces-same-held-reason](workflow-schedule-history-coalesces-same-held-reason.md) | Wiederholt gehaltene Termine in einem gezählten Verlaufseintrag lesen | spec only |
| [workflow-schedule-history-distinguishes-first-approval-from-renewal](workflow-schedule-history-distinguishes-first-approval-from-renewal.md) | Erstfreigabe von der Erneuerung einer alten Freigabe unterscheiden | spec only |
| [workspace-admin-keeps-both-disjoint-language-and-zone-edits](workspace-admin-keeps-both-disjoint-language-and-zone-edits.md) | Keep two administrators’ disjoint workspace edits | spec only |
| [workspace-admin-saves-generated-text-language-without-changing-member-ui-language](workspace-admin-saves-generated-text-language-without-changing-member-ui-language.md) | Save German as the workspace text default while a member keeps an English Cockpit interface | spec only |
| [workspace-monthly-spend-member-task-continues-this-month](workspace-monthly-spend-member-task-continues-this-month.md) | Wartende Mitgliedsaufgabe für diesen Monat automatisch fortsetzen | spec only |
| [workspace-monthly-spend-park-and-resume-model-work](workspace-monthly-spend-park-and-resume-model-work.md) | Park model work at the workspace monthly limit and resume it automatically | automated |
| [workspace-overlay-enforces-role-write-boundary](workspace-overlay-enforces-role-write-boundary.md) | Save a workspace overlay only as a role with settings write permission | spec only |
| [workspace-preserve-last-admin-until-successor-can-administer](workspace-preserve-last-admin-until-successor-can-administer.md) | Hand over workspace administration while keeping People manageable | spec only |
| [workspace-remove-group-access-retain-membership](workspace-remove-group-access-retain-membership.md) | Withdraw a selected group membership while preserving workspace access | spec only |
| [workspace-role-change-updates-open-session-authority](workspace-role-change-updates-open-session-authority.md) | Change People permissions for an already signed-in member | spec only |
| [workspace-zone-preserves-existing-personal-override](workspace-zone-preserves-existing-personal-override.md) | Persönliche Zeitzone nach Workspace-Änderung behalten | automated |
| [chat-first-01-first-turn-github-starter-saved-and-run](chat-first-01-first-turn-github-starter-saved-and-run.md) | Get a running workflow from the first chat turn | spec only |
| [chat-first-01-first-turn-probe-fails-card-stays-usable](chat-first-01-first-turn-probe-fails-card-stays-usable.md) | Recover when the probe of the first turn fails | spec only |
| [chat-first-02-gmail-oauth-inline-same-card](chat-first-02-gmail-oauth-inline-same-card.md) | Connect Gmail inside the card and finish the workflow with one confirmation | spec only |
| [chat-first-02-gmail-login-cancelled-card-stays-usable](chat-first-02-gmail-login-cancelled-card-stays-usable.md) | Keep working when the Gmail login is cancelled | spec only |
| [chat-first-03-agent-failed-run-repaired-in-chat](chat-first-03-agent-failed-run-repaired-in-chat.md) | Create an agent, let it fail once and repair it from the chat | spec only |
| [chat-first-03-agent-permission-declined-run-stays-stopped](chat-first-03-agent-permission-declined-run-stays-stopped.md) | Decline an agent's permission and see it stop safely | spec only |
| [chat-first-04-typed-yes-answers-open-card](chat-first-04-typed-yes-answers-open-card.md) | Confirm the one open final-run card by typing “ja” | automated |
| [chat-first-04-yes-without-open-card-writes-nothing](chat-first-04-yes-without-open-card-writes-nothing.md) | Typing “ja” without an open card is no confirmation | automated |
| [chat-first-04-double-click-has-one-effect](chat-first-04-double-click-has-one-effect.md) | A double click saves exactly once | automated |
| [chat-first-04-reload-mid-turn-resumes-card](chat-first-04-reload-mid-turn-resumes-card.md) | A reload in the middle of a turn resumes the card | automated |
| [chat-first-04-superseded-card-not-clickable](chat-first-04-superseded-card-not-clickable.md) | A replaced card cannot be clicked | spec only |
| [chat-first-05-many-items-search-filter-group-bulk](chat-first-05-many-items-search-filter-group-bulk.md) | Work through large collections | spec only |
| [chat-first-05-filter-without-matches-offers-reset](chat-first-05-filter-without-matches-offers-reset.md) | Recover from a filter that matches nothing | spec only |
| [chat-first-06-conversations-list-switch-pin-share](chat-first-06-conversations-list-switch-pin-share.md) | Manage conversations | spec only |
| [chat-first-06-deleted-conversation-link-offers-way-back](chat-first-06-deleted-conversation-link-offers-way-back.md) | Open a link to a conversation that no longer exists | spec only |
| [chat-first-07-chat-dock-and-form-make-same-change](chat-first-07-chat-dock-and-form-make-same-change.md) | Make the same change through the chat dock and through the form | spec only |
| [chat-first-07-form-error-keeps-input-and-offers-chat](chat-first-07-form-error-keeps-input-and-offers-chat.md) | Recover from an invalid form entry | spec only |
| [chat-first-08-note-edit-preview-use-in-chat](chat-first-08-note-edit-preview-use-in-chat.md) | Write a note and use it in the chat | spec only |
| [chat-first-08-refused-upload-keeps-draft](chat-first-08-refused-upload-keeps-draft.md) | Recover from a refused upload | spec only |
| [chat-first-09-settings-role-models-reconnect-revoke](chat-first-09-settings-role-models-reconnect-revoke.md) | Adjust AI roles, a connector and an approval rule | spec only |
| [chat-first-10-audit-shows-approval-from-first-turn](chat-first-10-audit-shows-approval-from-first-turn.md) | Find the approval of the first turn in the audit trail | spec only |
| [chat-first-10-audit-entry-of-deleted-workflow](chat-first-10-audit-entry-of-deleted-workflow.md) | Read an audit entry whose workflow was deleted | spec only |
| [chat-first-13-report-problem-from-failed-run](chat-first-13-report-problem-from-failed-run.md) | Report a problem from a failed run inside the chat | spec only |
| [chat-first-13-offline-feedback-queues-and-sends](chat-first-13-offline-feedback-queues-and-sends.md) | Report a problem while SubKit is unreachable | automated |
| [chat-first-20-task-question-answered-in-source-chat](chat-first-20-task-question-answered-in-source-chat.md) | Answer the question of a task without leaving the chat that created it | automated |
| [chat-first-14-final-run-card-saves-turns-on-and-runs-in-one-click](chat-first-14-final-run-card-saves-turns-on-and-runs-in-one-click.md) | Finish a new workflow with exactly one click on the final-run card | spec only |
| [chat-first-14-final-run-card-blocked-in-production-changes-nothing](chat-first-14-final-run-card-blocked-in-production-changes-nothing.md) | See why production is not possible yet, with nothing turned on or run | spec only |
| [chat-first-14-expired-final-run-card-asks-again](chat-first-14-expired-final-run-card-asks-again.md) | Pick up an expired final-run card without losing the prepared workflow | spec only |
| [chat-first-15-typed-yes-confirms-the-single-final-run-card](chat-first-15-typed-yes-confirms-the-single-final-run-card.md) | Confirm the one open final-run card by typing a short yes | spec only |
| [chat-first-15-typed-yes-with-two-final-run-cards-asks-once](chat-first-15-typed-yes-with-two-final-run-cards-asks-once.md) | Type yes while two final-run cards are open and get asked once which one | spec only |
| [chat-first-16-workspace-rule-confirms-the-final-run](chat-first-16-workspace-rule-confirms-the-final-run.md) | Let a workspace approval rule confirm the final run without a click | spec only |
| [chat-first-16-rule-that-misses-an-effect-keeps-the-card-open](chat-first-16-rule-that-misses-an-effect-keeps-the-card-open.md) | A workspace rule that does not cover every effect leaves the confirmation to the person | spec only |
| [chat-first-17-read-only-workflow-confirmed-once-then-runs-freely](chat-first-17-read-only-workflow-confirmed-once-then-runs-freely.md) | Confirm a read-only workflow once and run it later without another question | spec only |
| [chat-first-17-read-only-workflow-without-confirmation-does-not-run](chat-first-17-read-only-workflow-without-confirmation-does-not-run.md) | A read-only workflow whose first run is not confirmed does not run | spec only |
| [chat-first-18-confirmed-write-runs-on-schedule-without-a-new-question](chat-first-18-confirmed-write-runs-on-schedule-without-a-new-question.md) | Let a confirmed workflow that writes run on its schedule without asking again | spec only |
| [chat-first-18-write-never-executes-without-confirmation](chat-first-18-write-never-executes-without-confirmation.md) | Make sure no write reaches an external system without a human confirmation | spec only |
| [chat-first-19-public-connector-promoted-with-the-final-run](chat-first-19-public-connector-promoted-with-the-final-run.md) | Get a new public connector moved to production together with the final run | spec only |
| [chat-composer-writable-after-seeded-reference-turn](chat-composer-writable-after-seeded-reference-turn.md) | Keep writing in a chat that was started with an @ reference | spec only |
| [chat-composer-writable-when-seeded-reference-cannot-load](chat-composer-writable-when-seeded-reference-cannot-load.md) | Write in a chat whose @ reference cannot be loaded | spec only |
| [chat-message-during-running-turn-is-queued-and-sent-once](chat-message-during-running-turn-is-queued-and-sent-once.md) | Send a message while SubKit is still answering | spec only |
| [chat-transcript-order-matches-time-live-and-after-reload](chat-transcript-order-matches-time-live-and-after-reload.md) | Read a conversation in the order it happened | spec only |
| [chat-reauth-card-is-the-only-sign-in-link](chat-reauth-card-is-the-only-sign-in-link.md) | Reconnect a connector from the chat with one clear action | spec only |
| [connector-oauth-start-refuses-missing-client-secret](connector-oauth-start-refuses-missing-client-secret.md) | Learn why a connector cannot sign in before leaving SubKit | spec only |
| [account-sign-out-asks-for-credentials-again](account-sign-out-asks-for-credentials-again.md) | Sign out so that the next person must sign in | spec only |
| [chat-first-turn-builds-previews-and-shows-output](chat-first-turn-builds-previews-and-shows-output.md) | Get a working workflow with its real output in the first answer | spec only |
| [chat-first-turn-builds-agent-and-shows-first-result](chat-first-turn-builds-agent-and-shows-first-result.md) | Get a working agent with its first result in the first answer | spec only |
| [cockpit-source-view-query-isolated-first-navigation](cockpit-source-view-query-isolated-first-navigation.md) | Open the copied query on the first navigation after an isolated Engine restart. | automated |
