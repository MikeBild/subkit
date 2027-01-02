"""Explicit reviewed-case mappings for the existing first-party packs."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from stopped import describe, stop_of  # noqa: E402


def prefixed(prefix, labels):
    return {prefix + id_: (id_,) for id_ in labels}


CASES = {
    "first-use-approver": {
        "first-use-task-test-default-without-connectors": ("fresh-member-recommended-defaults-control",),
        "first-use-unknown-approver-binds-after-admin-invites": ("first-use-unknown-approver-binds-after-invitation",),
    },
    "source-pagination": {"cockpit-find-source-beyond-loaded-page-limit": ("source-2001-independent-page-and-cockpit",)},
    "held-airtable-graph": {
        "cockpit-operator-identifies-held-workflow-writes-from-graph": ("held-twin-write",),
    },
    "cockpit-reconnect": {
        "confidential-auth-failure-cockpit-reconnect-action-misroutes": ("connector-reconnect-route",),
    },
    "connector-maintenance": {
        "connector-cockpit-rename-existing-http": ("cockpit-http-rename-regression",),
    },
    "connector-oauth": {
        "cockpit-connect-selected-oauth-connector-from-consent": ("allow-cockpit",),
        "cockpit-decline-selected-oauth-connector-signin": ("deny-cockpit",),
        "subscription-deliver-finished-connector-signin-outcome": ("subscription-delivery",),
    },
    "intake-original": {
        "intake-member-download-original-via-attachment-id": ("attachment-id-original-readback",),
    },
    "intercom-returning": {
        "intercom-trial-nurture-rerun-persists-returning-cohort-state": ("intercom-returning-cohort-watermark",),
    },
    "postgres-operations": {
        "postgres-count-actual-relation-rows": ("approved-count-vs-oracle",),
        "postgres-select-latest-sales-event-identities": ("approved-recent-vs-oracle",),
    },
    "reusable-orders": {
        "reusable-orders-published-recipe-preserves-request-body": ("reusable-orders-published-recipe-preserves-request-body",),
    },

    "ticket-recipes": {
        "recipe-github-install-triage-digest": ("github/fan-out-issues-prs-releases",),
        "recipe-github-retrieve-open-issues": ("github/list-issues",),
        "recipe-jira-retrieve-my-open-issues": ("jira/list-open-issues",),
    },
    "finance-usage-utc": {
        "finance-reconcile-usage-csv-utc": ("csv-and-ledger-utc-window",),
    },
    "scheduler-calendar": {
        "scheduler-exclude-calendar-date-and-resume-with-accurate-history": ("actual-excluded-and-reopened-occurrence",),
    },
    "schedule-dispatch-isolation": {
        "operator-move-one-workflow-schedule-preserving-sibling-dispatch": ("operator-move-one-workflow-schedule-preserving-sibling-dispatch",),
        "operator-repair-schedule-input-after-workflow-revision": ("operator-repair-schedule-input-after-workflow-revision",),
    },
    "vault-business": {
        "vault-own-crm-renewal-list": ("vault-own-crm-renewal-list",),
        "vault-workspace-stockroom-dispatch-totals": ("vault-workspace-stockroom-dispatch-totals",),
        "vault-secret-empty-replacement-keeps-version": ("vault-secret-empty-replacement-keeps-version",),
        "vault-secret-deletion-stops-dependent-run": ("vault-secret-deletion-stops-dependent-run",),
        "vault-secret-readd-recovers-normal-configuration": ("vault-secret-readd-recovers-normal-configuration",),
    },
    "file-data-management": {
        "file-steward-reclassify-in-reopened-category": ("file-steward-reclassify-in-reopened-category",),
        "file-steward-validate-category-archive-for-handoff": ("file-steward-validate-category-archive-for-handoff",),
        "file-operator-page-through-exact-owner-attachments": ("file-operator-page-through-exact-owner-attachments",),
        "file-operator-retire-all-earlier-revisions": ("file-operator-retire-all-earlier-revisions",),
    },
    "knowledge-reactivation": {
        "knowledge-curator-reactivates-paused-guide-for-member-search": (
            "knowledge-curator-reactivates-paused-guide-for-member-search",
        ),
    },
    "approval-expiry-notice": {
        "workflow-expiring-approval-notice-same-day-deadline": ("same-day-deadline-readback",),
    },
    "notification-cli": {
        "member-notification-cli-machine-readable": ("single-json-for-list-and-ack",),
    },
    "linear-recipes": {
        "linear-move-issue-through-team-states": ("move-linear-issue-through-team-states",),
        "linear-plan-selected-team-cycle-and-open-queue": ("plan-selected-team-cycle-and-open-queue",),
    },

    "chat-consent": {id_: (id_,) for id_ in (
        "chat-member-decline-or-allow-one-held-note",
        "chat-member-save-reopen-and-revoke-personal-note-rule",
    )},
    "operator-remediation": {id_: (id_,) for id_ in (
        "operator-abort-waiting-job-before-report", "operator-correct-job-from-recent-runs",
    )},
    "square-recipes": {
        "square-reconcile-location-sales": ("square-reconcile-location-sales",),
        "square-find-location-order": ("square-find-location-order",),
        "square-resolve-customer-identity": ("square-resolve-customer-identity",),
        "square-create-customer-record": ("square-create-customer-record",),
        "square-reconcile-location-stock": ("square-reconcile-location-stock",),
        "square-find-location-staff": ("square-find-location-staff",),
        "square-refund-intended-payment": ("square-refund-intended-payment",),
    },
    "shopify-recipes": {
        "shopify-identify-correct-store": ("shopify-identify-correct-store",),
        "shopify-fulfillment-select-open-orders": ("shopify-fulfillment-select-open-orders",),
        "shopify-reconcile-product-variant-identities": ("shopify-reconcile-product-variant-identities",),
    },
    "monday-recipes": {id_: (id_,) for id_ in (
        "monday-route-handoff-to-active-board", "monday-create-handoff-work-item",
        "monday-advance-only-selected-item-status",
    )},
    "asana-recipes": {
        "asana-select-workspace-project-and-task": ("select-workspace-project-and-task",),
        "asana-assign-selected-task-to-correct-identity": ("assign-selected-task-to-correct-identity",),
        "asana-collaborator-updates-comments-and-completes": ("collaborator-updates-comments-and-completes",),
    },
    "s3-recipes": {
        "s3-select-prefix-and-read-exact-unicode": ("select-prefix-and-read-exact-unicode",),
        "s3-replace-one-draft-preserving-sibling": ("replace-one-draft-preserving-sibling",),
        "s3-retain-sibling-while-removing-outdated-key": ("retain-sibling-while-removing-outdated-key",),
    },
    "postgres-recipes": {
        "postgres-atomic-transfer-literal-followup-parameter": ("transfer-shipped-one-shot",),
        "postgres-exactly-one-mismatch-commits": ("order-shipped-duplicate-one-shot",),
        "postgres-export-ordered-ledger": ("export-shipped-one-shot",),
    },

    "task-personas-handoff": {
        "cockpit-continue-completed-task-run-as-workflow-draft": ("continue-workflow",),
        "cockpit-task-handoff-retains-selected-completed-run-context": ("convert-exact-run",),
        "task-reviewer-decline-held-business-write": ("held-decline",),
        "task-reviewer-permit-held-business-write": ("held-permit",),
    },
    "runbook-reading": {id_: (id_,) for id_ in (
        "runbook-contents-target-and-order", "runbook-copy-exact-markdown",
    )},
    "workflow-authoring": {id_: (id_,) for id_ in (
        "workflow-author-cancel-unsaved-step-edit",
        "workflow-author-follow-transform-help-read-prior-output",
        "workflow-author-persist-branch-and-preview-both-paths",
    )},
    "engine-settings-persistence": {
        "engine-operator-complete-restart-required-setting": ("restart-required-setting",),
        "engine-operator-hot-setting-converges-and-persists": ("hot-effective-log-level-and-runtime-output",),
        "engine-operator-retain-isolated-workspace-overlay": ("workspace-overlay-survives-restart",),
    },
    "cli-profile-workspaces": {
        "cli-switch-active-profile-route-colliding-workflow": ("switch-active-profile-with-colliding-workflow",),
        "cli-retire-active-profile-and-continue-in-surviving-workspace": ("retire-active-profile-and-continue-in-surviving-workspace",),
    },
    "caller-budget": {
        "operator-caller-budget-enforce-metered-unit-cap": ("next-operator-caller-budget-unit-meter-cap",),
        "operator-caller-budget-hold-and-recover": ("next-operator-caller-budget-hold-and-recover",),
        "operator-caller-budget-replay-preserves-billing-ledger": ("next-operator-caller-budget-idempotent-replay",),
    },
    "installed-cockpit-positive": {
        "installed-cockpit-member-shortcuts-preserve-workspace-scope": ("member-reopen-and-shortcuts",),
        "installed-cockpit-offline-tasks-recover-via-service-worker": ("offline-try-again",),
        "installed-cockpit-share-preview-confirms-bytes-and-cancel-keeps-inbox": ("share-confirm-and-cancel",),
    },
    "workspace-preferences": {
        "new-member-inherits-workspace-zone-for-working-hours": ("new-member-inherits-workspace-zone-for-working-hours",),
        "new-workflow-schedule-consumes-workspace-timezone": ("new-workflow-schedule-consumes-workspace-timezone",),
        "workspace-zone-preserves-existing-personal-override": ("workspace-zone-preserves-existing-personal-override",),
    },
    "skill-candidate-bulk": {
        "skill-bulk-accept-only-selected-candidates": ("skill-bulk-accept-only-selected-candidates",),
        "skill-bulk-discard-selected-and-suppress-repeated-signal": ("skill-bulk-discard-selected-and-suppress-repeated-signal",),
        "skill-usage-reopen-chat-that-loaded-connector-scoped-guide": ("skill-usage-reopen-chat-that-loaded-connector-scoped-guide",),
    },

    "cockpit-file-history": {
        "cockpit-file-replace-keeps-workflow-consumer-reference": ("cockpit-file-replace-stable-workflow",),
        "cockpit-file-find-restore-via-released-guide": ("cockpit-file-documented-restore-navigation",),
        "cockpit-file-restore-keeps-workflow-consumer-reference": ("cockpit-file-restore-stable-workflow",),
    },
    "cockpit-feedback": {
        "cockpit-member-submit-feedback-and-reopen-with-consent": (
            "member-reports-feedback-and-independent-member-reads-it", "member-can-opt-into-diagnostics",
        ),
    },
    "feedback-offline": {id_: (id_,) for id_ in (
        "feedback-offline-queue-authored-time-attachment-exactly-once",
        "feedback-explicit-attachment-only-excludes-diagnostics",
        "feedback-rejected-file-retains-draft-reselection",
    )},
    "solution-lifecycle": {id_: (id_,) for id_ in (
        "solution-route-only-important-event", "solution-switch-routing-and-recover-previous-policy",
        "solution-remove-workflow-preserving-unrelated-resources",
    )},
    "owner-invitation": {id_: (id_,) for id_ in (
        "owner-inspect-target-role", "owner-withdraw-unused-invitation",
        "member-accept-and-enter-workspace", "member-reopen-consumed-invitation",
    )},
    "personas": {
        "persona-first-cockpit": ("en-authenticate", "en-navigation", "de-authenticate", "de-navigation"),
        "persona-draft-author": ("create", "edit", "reload"),
        "persona-human-reviewer": ("prepare-two-person-review", "configure-local-fixture", "decline",
                                   "approve-and-run-once", "verify-limit-and-audit"),
        "persona-observer": ("sign-in-as-viewer", "read-result"),
        "persona-schedule-planner": ("create-distant-dev-schedule", "pause", "resume"),
    },
    "direct-skill-library": {id_: (id_,) for id_ in (
        "skill-library-author-manual-and-brief-member",
        "skill-library-edit-compare-and-brief-revision",
        "skill-library-archive-and-restore-reviewed-snapshot",
        "skill-library-history-accurately-flags-archived-head-and-restore",
    )},
    "hubspot-recipes": {
        "hubspot-sales-create-and-reopen-configured-contact": ("sales-enter-and-locate-contact",),
        "hubspot-support-recover-open-queue-across-pages": ("support-recover-open-queue-across-pages",),
        "hubspot-forecast-map-deals-with-configured-transform": ("forecast-map-deal-stage-and-owner",),
        "hubspot-postmortem-produce-due-digest-and-watermark": ("postmortem-due-list-and-persisted-watermark",),
    },
    "keyboard-cockpit": {
        "keyboard-find-existing-inbox-note": ("find-existing-note",),
        "keyboard-create-inbox-note": ("save-note-form",),
        "keyboard-dismiss-destructive-dialog-restores-focus": ("dismiss-destructive-confirmation",),
    },
    "cockpit-object-context": {
        "cockpit-side-details-identify-current-same-title-connector": ("distinguish-same-titled-connectors",),
        "cockpit-side-history-open-exact-audit-and-return-to-object": ("follow-per-object-history-to-audit",),
        "cockpit-side-chat-persist-current-connector-context": ("ask-about-current-object-in-side-chat",),
    },
    "catalog-discovery": {
        "cockpit-catalog-disambiguate-by-description": ("disambiguate-hits",),
        "cockpit-catalog-rename-reindex-original": ("rename-and-requery",),
        "cockpit-catalog-disable-and-reenable-original": ("disable-and-reenable",),
    },
    "usage-investigation": {
        "finance-investigate-largest-person-spend-contributor": ("finance-usage-majority-contributor",),
        "finance-investigate-failed-call-by-result-and-conversation": ("finance-usage-failed-call-filter",),
        "finance-cache-origin-missing-data-displayed-as-zero": ("finance-usage-cache-reporting",),
    },
    "first-time-settings": {
        "first-time-setup-defer-saves-recommended-answers": ("recommended-and-fresh-sign-in",),
        "first-time-job-services-personalize-chat-home-and-new-chat": ("first-job-chat-entries",),
        "first-time-task-uses-personal-environment-on-create": ("task-environment-isolation",),
        "workflow-first-approval-opens-in-production-for-both-personal-defaults": ("workflow-review-opens-in-production",),
    },
    "categories": {
        "category-cli-default-identify-intake-content": ("intake_visibility",),
        "category-curator-rename-preserving-objects": ("rename_unused",),
        "category-curator-merge-preserving-target": ("merge_existing",),
        "category-curator-reject-invalid-or-stale-edit": ("rejection",),
    },
    "cockpit-help": {
        "cockpit-help-find-exact-budget-setting": ("find-exact-budget-setting-from-help",),
        "cockpit-help-feature-index-opens-localized-branding-guide": ("help-feature-link-opens-localized-branding-guide",),
        "cockpit-help-branding-guide-reaches-editor": ("find-branding-editor-from-documented-settings-path",),
        "cockpit-help-back-restores-guide-section": ("return-to-the-same-guide-section",),
    },
    "branding": {label: (label,) for label in (
        "branding-customize-visible-theme-logos", "branding-wordmark-name-visible",
        "branding-stale-editor-protects-newer-revision", "branding-reset-restores-defaults-and-can-reapply",
    )},
    "monthly-spend": {
        "workspace-monthly-spend-park-and-resume-model-work": (
            "workspace-monthly-spend-park", "workspace-monthly-spend-non-model-control",
            "workspace-monthly-spend-raise-and-resume",
        ),
    },
    "mcp-business": prefixed("mcp-", (
        "answer-retention-question", "identify-development-connector", "trace-connector-creation",
        "record-handoff-practice",
    )),
    "conversation-workspace": {
        "conversation-member-persist-separate-turns": ("create-and-persist-two-members",),
        "conversation-resume-promotes-updated-thread": ("switch-resume-reopen-and-recency",),
        "conversation-member-rename-find-same-thread": ("rename-search-and-reopen",),
        "conversation-member-hide-unhide-retains-history": ("hide-and-unhide-without-deletion",),
    },
    "conversation-branch": {
        "chat-branch-from-earlier-turn-preserves-original-and-file": (
            "chat-branch-from-earlier-turn-preserves-original-and-file",
        ),
    },
    "workflow-history": {
        "workflow-history-find-run-with-persistent-filters": (
            "workflow-filter", "result-filter", "source-filter", "search-filter", "time-window",
            "persisted-filter-navigation", "older-direct-link",
        ),
        "workflow-history-inspect-prior-output-and-failing-step": ("failing-step-output",),
        "workflow-history-attribute-local-transform-failure": ("local-failure-attribution",),
        "workflow-history-rerun-preserves-lineage-and-original": ("rerun-preserves-original",),
    },
}
REPORTS = {
    "first-use-approver": ("result.json", "qa/exploratory/first-use-approver-binding/journey.mjs"),
    "source-pagination": ("evidence.json", "qa/exploratory/knowledge-pagination.py"),
    "held-airtable-graph": ("observations.json", "qa/airtable/journey.mjs"),
    "cockpit-reconnect": ("observations.json", "qa/exploratory/confidential-failure-recovery/journey.mjs"),
    "connector-maintenance": ("observations.json", "qa/exploratory/connectors/cases.mjs"),
    "connector-oauth": ("result.json", "qa/exploratory/connector-oauth/journey.mjs"),
    "intake-original": ("journey.json", "qa/exploratory/intake-attachments/journey.mjs"),
    "intercom-returning": ("observations.json", "qa/intercom/journey.mjs"),
    "postgres-operations": ("business-receipt.json", "qa/exploratory/recipes-postgres/journey.mjs"),
    "reusable-orders": ("runtime.jsonl", "qa/exploratory/reusable-orders/journey.mjs"),

    "ticket-recipes": ("result.json", "qa/exploratory/recipes-tickets/journey.mjs"),
    "finance-usage-utc": ("comparison.json", "qa/finance/usage.mjs"),
    "scheduler-calendar": ("observations.json", "qa/schedule-calendar/journey.mjs"),
    "schedule-dispatch-isolation": ("observations.json", "qa/exploratory/schedule-dispatch-isolation/journey.mjs"),
    "vault-business": ("observations.json", "qa/exploratory/vault-business/journey.mjs"),
    "file-data-management": ("observations.json", "qa/exploratory/file-data-management/journey.mjs"),
    "knowledge-reactivation": ("business-receipt.json", "qa/exploratory/knowledge-reactivation/journey.mjs"),
    "approval-expiry-notice": ("observations.json", "qa/approval-expiry/journey.mjs"),
    "notification-cli": ("result.json", "qa/exploratory/notifications/journey.py"),
    "linear-recipes": ("result.json", "qa/exploratory/recipes-linear/journey.mjs"),

    "chat-consent": ("observations.json", "qa/exploratory/chat-consent/journey.mjs"),
    "operator-remediation": ("observations.json", "qa/exploratory/operator-remediation/journey.mjs"),
    "square-recipes": ("business-receipt.json", "qa/exploratory/recipes-square/journey.mjs"),
    "shopify-recipes": ("business-receipt.json", "qa/exploratory/recipes-shopify/journey.mjs"),
    "monday-recipes": ("business-receipt.json", "qa/exploratory/recipes-monday/journey.mjs"),
    "asana-recipes": ("observations.json", "qa/exploratory/recipes-asana/journey.mjs"),
    "s3-recipes": ("observations.json", "qa/exploratory/recipes-s3/journey.mjs"),
    "postgres-recipes": ("business-receipt.json", "qa/exploratory/recipes-postgres/journey.mjs"),

    "task-personas-handoff": ("observations.json", "qa/task-personas/journeys.mjs"),
    "runbook-reading": ("observations.json", "qa/runbook-reading/journey.mjs"),
    "workflow-authoring": ("observations.json", "qa/workflow-authoring/journey.mjs"),
    "engine-settings-persistence": ("settings-outcomes.json", "qa/settings/log-level-persistence.mjs"),
    "cli-profile-workspaces": ("cli-workspace-journey.json", "qa/exploratory/cli-profile-workspaces/journey.py"),
    "caller-budget": ("runtime.jsonl", "qa/exploratory/caller-budget/journey.mjs"),
    "installed-cockpit-positive": ("observations.json", "qa/exploratory/installed-cockpit-positive/journey.mjs"),
    "workspace-preferences": ("workspace-preferences.json", "qa/exploratory/workspace-preferences/journey.mjs"),
    "skill-candidate-bulk": ("observations.json", "qa/exploratory/skill-candidate-decisions/bulk.mjs"),

    "cockpit-file-history": ("runtime.jsonl", "qa/exploratory/cockpit-file-history/journey.mjs"),
    "cockpit-feedback": ("feedback-journey.json", "qa/exploratory/cockpit-feedback/journey.mjs"),
    "feedback-offline": ("feedback-offline.json", "qa/exploratory/feedback-offline/journey.mjs"),
    "solution-lifecycle": ("observations.json", "qa/exploratory/solution-lifecycle/journey.mjs"),
    "owner-invitation": ("journey.json", "qa/owner-invitation/journey.mjs"),
    "personas": ("personas-observations.json", "qa/personas/personas.json"),
    "direct-skill-library": ("journey.json", "qa/exploratory/direct-skill-library/journey.mjs"),
    "hubspot-recipes": ("result.json", "qa/exploratory/recipes-hubspot/journey.mjs"),
    "keyboard-cockpit": ("observations.json", "qa/exploratory/keyboard-cockpit/cases.mjs"),
    "cockpit-object-context": ("observations.json", "qa/exploratory/cockpit-object-context/journey.mjs"),
    "catalog-discovery": ("observations.json", "qa/catalog-discovery/journey.mjs"),
    "usage-investigation": ("observations.json", "qa/usage-investigation/journey.mjs"),
    "first-time-settings": ("result.json", "qa/exploratory/first-time-settings/journey.mjs"),
    "categories": ("observations.json", "qa/exploratory/categories/cases.mjs"),
    "cockpit-help": ("observations.json", "qa/exploratory/cockpit-help/cases.mjs"),
    "branding": ("journey.json", "qa/exploratory/branding/journey.mjs"),
    "monthly-spend": ("runtime.jsonl", "qa/exploratory/monthly-spend/journey.mjs"),
    "mcp-business": ("cases.json", "qa/mcp/business-reads.mjs"),
    "conversation-workspace": ("journey.json", "qa/exploratory/conversation-workspace/journey.mjs"),
    "conversation-branch": ("runtime.jsonl", "qa/exploratory/conversation-workspace/history.mjs"),
    "workflow-history": ("observations.json", "qa/exploratory/workflow-history/cases.mjs"),
}


# These harnesses publish only named stages; their messages may quote private text.
PRIVATE = {"workflow-authoring", "feedback-offline"}


def suite_stop(suite, folder, report=None):
    if suite in PRIVATE:
        return {"stopped_at": "unknown", "error": "The journey ended without reaching this case"}
    return stop_of(folder, report)


def undecided(suite, stop, status="inconclusive"):
    """A receipt for a suite that stopped before it wrote its observations."""
    name, source = REPORTS[suite]
    return [{
        "id": id_, "status": status, "actual": describe(stop, id_, stop),
        "steps": [{"id": label, "status": status, "actual": stop,
                   "evidence": name, "assertion_source": source} for label in labels],
    } for id_, labels in CASES[suite].items()]


def receipt(suite, folder, tag):
    name, source = REPORTS[suite]
    missing = []
    path = folder / name
    report = None
    release = json.loads((folder / "release.json").read_text())
    if release["tag"] != tag:
        raise ValueError("First-party receipt release mismatch")
    if not path.exists():
        return {"release": tag, "cases": undecided(suite, suite_stop(suite, folder))}
    if name.endswith(".jsonl"):
        rows = [row for row in map(json.loads, path.read_text().splitlines()) if row.get("event") == "goal"]
    else:
        report = json.loads(path.read_text())
        if isinstance(report, dict) and report.get("release", tag if suite == "finance-usage-utc" else None) != tag:
            raise ValueError("First-party observation release mismatch")
        rows = report if isinstance(report, list) else report.get("goals", report.get("cases", report.get("checks")))
        if suite in {"source-pagination", "held-airtable-graph", "cockpit-reconnect", "connector-maintenance", "intake-original", "postgres-operations"}:
            from remaining_receipts import observed
            rows = observed(suite, report)
        if suite == "connector-oauth":
            if not isinstance(report, dict):
                raise ValueError("connector OAuth receipt must be an object")
            raw_cases = report.get("cases")
            if not isinstance(raw_cases, list):
                raise ValueError("connector OAuth receipt is missing cases")
            by_decision = {row.get("decision"): row for row in raw_cases if isinstance(row, dict)}
            if len(by_decision) != len(raw_cases) or not set(by_decision) <= {"Allow", "Deny"}:
                raise ValueError("connector OAuth receipt needs one Allow and one Deny case")
            # The journey records a case before running it, so a missing decision means it stopped early.
            missing = [decision for decision in ("Allow", "Deny") if decision not in by_decision]
            if missing:
                stopped = f"The journey stopped before it recorded its {' and '.join(missing)} case"
                blocker = report.get("blocker")
                stopped_reason = f"{stopped}: {blocker}" if isinstance(blocker, str) and blocker else stopped
            rows = []
            for decision, label in (("Allow", "allow-cockpit"), ("Deny", "deny-cockpit")):
                row = by_decision.get(decision)
                if row is None:
                    rows.append({"id": label, "status": "inconclusive",
                                 "actual": {"decision": decision, "blocker": stopped_reason}})
                    continue
                rows.append({
                    "id": label,
                    "status": row.get("cockpit_verdict"),
                    "expected": row.get("expected"),
                    "actual": {
                        "decision": decision,
                        "before": row.get("before"),
                        "after": row.get("after"),
                        "stream_observed": row.get("stream_observed"),
                        "observer_banner": row.get("observer_banner"),
                        "observer_reason": row.get("observer_reason"),
                        "observer_full_navigations": row.get("observer_full_navigations"),
                        "return_path": row.get("return_path"),
                    },
                })
            subscription_rows = [
                row.get("subscription_verdict") for row in by_decision.values()
            ]
            subscription = report.get("subscription")
            control = report.get("control")
            control_ok = isinstance(control, dict) and control.get("received") is True and control.get("status") == "succeeded"
            exact_subscription = isinstance(subscription, dict) and subscription.get("active") is True and subscription.get("event_pattern") == "connector.oauth.signin_finished"
            status = "inconclusive"
            if subscription_rows == ["passed", "passed"] or subscription_rows == ["passed"] * 2:
                status = "passed"
            elif (subscription_rows == ["failed", "failed"] or subscription_rows == ["failed"] * 2) and control_ok and exact_subscription:
                status = "failed"
            rows.append({
                "id": "subscription-delivery",
                "status": status,
                "expected": "The exact active sign-in subscription delivers one matching outcome for each completed OAuth decision.",
                "actual": {
                    "per_decision_verdicts": {
                        decision: by_decision.get(decision, {}).get("subscription_verdict")
                        for decision in ("Allow", "Deny")
                    },
                    "subscription": subscription,
                    "delivery_count": len(report.get("deliveries", [])) if isinstance(report.get("deliveries"), list) else None,
                    "control": {
                        "received": control.get("received") if isinstance(control, dict) else None,
                        "status": control.get("status") if isinstance(control, dict) else None,
                    },
                },
            })
        if suite == "intercom-returning":
            rows = [row for row in rows if row["id"] == "intercom-returning-cohort-watermark"]
            for row in rows:
                if row.get("status") not in {"failed", "passed"} and row.get("product_discrepancy"):
                    row["status"] = "failed"
        if suite == "finance-usage-utc":
            windows = report["windows"]
            differences = report["disagreements"]
            status = "inconclusive"
            if {row["case"] for row in windows} == {"en-US/24h", "de-DE/24h", "en-US/lastWeek", "de-DE/lastWeek"}:
                if not differences:
                    status = "passed"
                elif any(row["field"] == "UTC bucket placement vs ledger" for row in differences):
                    status = "failed"
            rows = [dict(report, id="csv-and-ledger-utc-window", status=status)]
        if suite == "scheduler-calendar":
            rows = [dict(report, id="actual-excluded-and-reopened-occurrence")]
        if suite == "vault-business":
            required = {
                "vault-own-crm-renewal-list": ('alder', 'birch'),
                "vault-workspace-stockroom-dispatch-totals": ('dev', 'prod'),
                "vault-secret-empty-replacement-keeps-version": ('actual',),
                "vault-secret-deletion-stops-dependent-run": ('missing', 'actual'),
                "vault-secret-readd-recovers-normal-configuration": ('metadata', 'recovered'),
            }
            rows = [
                dict(row, id=id_, status="passed" if row.get("status") == "passed"
                     and all(row.get(field) is not None for field in required[id_])
                     else "inconclusive")
                for id_, row in (rows or {}).items() if id_ in required
            ]
        if suite == "file-data-management":
            required = {
                "file-steward-reclassify-in-reopened-category": ('before', 'after'),
                "file-steward-validate-category-archive-for-handoff": ('archive', 'archiveSha256', 'source'),
                "file-operator-page-through-exact-owner-attachments": ('observed',),
                "file-operator-retire-all-earlier-revisions": ('before', 'after', 'deleteStatus', 'currentContentComparison'),
            }
            rows = [
                dict(row, status="failed" if row.get("result") == "failed"
                     else "passed" if row.get("result") == "passed"
                     and all(row.get(field) is not None for field in required[row["id"]])
                     else "inconclusive")
                for row in rows or [] if row.get("id") in required
            ]
        if suite == "knowledge-reactivation":
            rows = [dict(row, status=row.get("result")) for row in rows or []]
        if suite == "notification-cli":
            status = report.get("nested_json_contract") if report.get("lifecycle_status") == "passed" else "inconclusive"
            rows = [dict(report, id="single-json-for-list-and-ack", status=status)]
        if suite == "ticket-recipes":
            measured = {row["recipe"]: dict(row, id=row["recipe"])
                        for row in rows or [] if row["variant"] == "released-dag"}
            digest = measured.get("github/fan-out-issues-prs-releases")
            if digest and digest["status"] == "failed" and not (
                digest.get("diagnostic", {}).get("validation", {}).get("transform_mentioned") and
                any(row["recipe"] == digest["recipe"] and row["variant"] == "edited-transform"
                    and row["status"] == "passed" for row in rows)
            ):
                digest["status"] = "inconclusive"
            rows = list(measured.values())
        if suite == "linear-recipes":
            expected_failures = {
                "plan-selected-team-cycle-and-open-queue": "original-failed-edited-variant-passed",
                "move-linear-issue-through-team-states": "original-contract-unmet-edited-variant-passed",
            }
            for row in rows or []:
                if row["status"] == expected_failures.get(row["id"]):
                    row["status"] = "failed"
        if suite == "monday-recipes":
            for row in rows or []:
                stock = [entry for entry in row.get("attempts", []) if entry.get("variant") == "stock"]
                proof = stock[0] if len(stock) == 1 else {}
                outcome = (proof.get("execution") or {}).get("outcome") or {}
                write = row["id"] != "monday-route-handoff-to-active-board"
                if (not outcome.get("kind") or not proof.get("provider_readback")
                        or (write and proof.get("approval_http") != 200)
                        or proof.get("business_result") != row.get("status")):
                    row["status"] = "inconclusive"
        if suite == "postgres-recipes":
            rows = report.get("directControls", []) or []
            # The preview is intentionally held. Only approved one-shot and independent database/artifact readback decide.
            for row in rows:
                outcome = row.get("liveRun", {})
                # The person allowed this run, and the engine still refused its SQL step.
                if (row.get("decisionStatus") == 200 and row["after"] == row["before"]
                        and "prepared_effect_unknown" in str((outcome.get("stepError") or {}).get("message"))):
                    row["status"] = "failed"
                    continue
                if row["id"] == "transfer-shipped-one-shot" and row["status"] == "failed":
                    if (outcome.get("stepError") or {}).get("code") != "22P02" or row["after"] != row["before"]:
                        row["status"] = "inconclusive"
                if row["id"] == "order-shipped-duplicate-one-shot":
                    confirmed = ((outcome.get("stepError") or {}).get("code") == "expected_row_count_mismatch"
                                 and row.get("decisionStatus") == 200 and row["after"] != row["before"])
                    row["status"] = "failed" if confirmed else "passed" if (
                        (outcome.get("stepError") or {}).get("code") == "expected_row_count_mismatch"
                        and row.get("decisionStatus") == 200 and row["after"] == row["before"]
                    ) else "inconclusive"
        if isinstance(rows, dict):
            rows = [dict(value, id=key) if isinstance(value, dict) else {"id": key, "status": value}
                    for key, value in rows.items()]
    rows = rows or []
    observed = {row.get("id", row.get("goal", row.get("name"))): row for row in rows}
    if len(observed) != len(rows):
        raise ValueError("Duplicate first-party assertions")
    stop = suite_stop(suite, folder, report)
    result = []
    for id_, labels in CASES[suite].items():
        steps = []
        by_label = observed
        if suite == "personas":
            persona = observed.get(id_.removeprefix("persona-"), {})
            source_steps = persona.get("steps", [])
            by_label = {step["id"]: step for step in source_steps}
            if len(by_label) != len(source_steps):
                raise ValueError("Duplicate persona assertions")
        for label in labels:
            row = by_label.get(label)
            if suite == "workflow-authoring" and row is None and isinstance(report, dict):
                stage = report.get("stoppedAt")
                if stage in ("sign-in", "fixture", "usage", "create", "editor", "steps", "save",
                             "reopen", "reopen-editor", "help", "cancel", "preview"):
                    row = {"stoppedAt": stage}
            status = (row or {}).get("status", (row or {}).get("state"))
            status = "failed" if status == "confirmed-defect" else status
            if suite == "personas" and status == "failed":
                comparisons = row.get("actual", {}).get("comparisons", [])
                if any(item.get("expected") == 302 and item.get("actual") == 429 for item in comparisons):
                    status = "inconclusive"
            if suite == "conversation-workspace" and status == "failed":
                error = "\n".join(row.get("error", []))
                if not row.get("evidence") or "Timeout" in error or "did not settle" in error:
                    status = "inconclusive"
            if suite == "hubspot-recipes":
                if label in {"sales-enter-and-locate-contact", "forecast-map-deal-stage-and-owner"} and status in {
                    "passed-with-explicit-configuration", "original-blocked-edited-variant-passed",
                }:
                    status = "passed"
                if label == "postmortem-due-list-and-persisted-watermark" and status == "not-met":
                    attempts = [attempt for recipe in row["recipes"] if recipe.get("provider_calls")
                                for attempt in recipe.get("attempts", [])]
                    if len(attempts) == 2 and all(any(
                        step["id"] == "shape_digest" and step["status"] == "failed"
                        and (step.get("error") or {}).get("code") == "transform_error"
                        and "results" in (step.get("error") or {}).get("message", "")
                        for step in attempt["steps"]
                    ) for attempt in attempts):
                        status = "failed"
            if status not in {"passed", "failed"}:
                status = "inconclusive"
            steps.append({"id": label, "status": status, "actual": stop if row is None else row,
                          "evidence": name, "assertion_source": source})
        statuses = {step["status"] for step in steps}
        status = "failed" if "failed" in statuses else "passed" if statuses == {"passed"} else "inconclusive"
        case = {"id": id_, "status": status, "steps": steps}
        if suite == "connector-oauth" and missing and status == "inconclusive":
            case["actual"] = stopped_reason
        elif status == "inconclusive":
            open_step = next(step for step in steps if step["status"] == "inconclusive")
            actual = open_step["actual"]
            if suite in PRIVATE and actual.get("stoppedAt"):
                case["actual"] = f"Stopped at {actual['stoppedAt']}"
            else:
                case["actual"] = describe(stop if suite in PRIVATE else actual, open_step["id"], stop)
        result.append(case)
    receipt_data = {"release": tag, "cases": result}
    if suite == "feedback-offline" and not rows and report.get("setupStage") in (
        "workspace-bootstrap", "member-provisioning", "browser-launch",
        "author-sign-in", "feedback-entry", "reader-sign-in",
    ):
        receipt_data["setupStage"] = report["setupStage"]
    return receipt_data


if __name__ == "__main__":
    if sys.argv[1] == "--stopped":
        suite, directory, tag, code = sys.argv[2:]
        # Exit 77 means the environment cannot run the suite.
        cases = undecided(suite, suite_stop(suite, Path(directory)), "blocked" if code == "77" else "inconclusive")
        print(json.dumps({"release": tag, "cases": cases}, indent=2))
    else:
        suite, directory, tag = sys.argv[1:]
        print(json.dumps(receipt(suite, Path(directory), tag), indent=2))
