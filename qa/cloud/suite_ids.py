import json
from pathlib import Path

from first_party import CASES as FIRST_PARTY_CASES

ROOT = Path(__file__).resolve().parents[2]

AUDIT_INCIDENT_ID = "audit-investigate-failed-prod-run-and-reopen-actor-export"
SETUP_CHOICE_ID = "setup-pair-choice-hidden-before-second-approver-joins"
SETUP_PERSONAL_ID = "setup-personal-me-preserves-existing-workspace-pair-policy"
SETUP_AUDIT_ID = "approval-policy-audit-source-omitted"
KNOWLEDGE_PACKAGE_IDS = {
    "curated-knowledge-package-review-and-readback": "knowledge-package-admit-source-to-destination-members",
    "curated-knowledge-package-local-edit-conflict": "knowledge-package-report-destination-edit-conflict",
}
CLI_SUPPORT_IDS = {
    "distinguish invalid credential from outage": "cli-support-distinguish-invalid-key-from-engine-outage",
    "recover and refresh diagnosis": "cli-support-repair-setup-and-confirm-new-diagnosis",
    "follow the suggested detailed diagnosis": "cli-support-follow-doctor-per-section-json-hint",
    "stream parseable line-delimited logs": "cli-support-consume-documented-ndjson-logs",
    "correlate an auth denial for support": "cli-support-correlate-auth-incident-trace",
}
QUIET_HOURS_IDS = {
    "save-cross-midnight-choices-in-cockpit": "notification-settings-save-cross-midnight-working-hours",
    "partial-put-preserves-omitted-fields": "notification-settings-preserve-fields-on-partial-update",
    "reject-no-days-and-preserve-saved-choice": "notification-settings-reject-empty-working-days",
    "needs-you-visible-outside-saved-working-hours": "notification-settings-keep-attention-visible-during-quiet-hours",
    "change-to-daily-and-reopen-in-two-new-sessions": "notification-settings-switch-to-daily-and-reopen",
}
COMMUNICATIONS_IDS = {
    "room": "recipe-slack-post-digest-to-selected-room",
    "revise": "recipe-slack-revise-same-announcement",
    "react": "recipe-slack-react-without-altering-message",
    "email": "recipe-sendgrid-deliver-one-transactional-email",
    "analytics": "solution-ga4-daily-gmail-digest-approve-installed",
    "email-templates": "sendgrid-find-registration-confirmation-template",
    "email-template-send": "sendgrid-render-personalized-registration-confirmation",
}
CLI_FILE_IDS = (
    "files-upload-and-retrieve-exact-content",
    "files-duplicate-display-name",
    "files-rename-preserves-content",
    "files-unconfirmed-non-tty-delete",
    "files-deleted-content-inaccessible",
)
INTAKE_ROADMAP = ROOT / "qa/roadmap/release-v12.1.6-intake-decision-tranche.v1.json"
INTAKE_CASE_IDS = frozenset(
    spec["id"] for spec in json.loads(INTAKE_ROADMAP.read_text())["specs"]
    if spec["recurring_role"] == "case"
)
REGRESSION_SUITES = {
    "twilio-recipes": frozenset((
        "twilio-support-read-specific-delivery",
        "twilio-finance-reconcile-balance-currency",
        "twilio-send-one-unicode-reminder",
    )),
    "cli-admin": frozenset((
        "cli-admin-provision-named-automation-identity",
        "cli-admin-delegate-workflow-inventory-read",
        "cli-admin-retarget-paused-outbound-subscription",
    )),
    "cli-workbook-extract": frozenset(("cli-submit-local-workbook-for-native-extraction",)),
    "cli-engine-alignment": frozenset((
        "cli-align-installed-version-to-older-engine",
        "cli-restore-retained-release-after-update",
    )),
    "cli-profile-local": frozenset((
        "cli-add-profile-preserves-active-selection-until-use",
        "cli-operator-recover-mistyped-profile",
        "cli-retire-saved-engine-profile",
    )),
    "business-data-decisions": frozenset((
        "half-even-reconcile-mixed-statement", "appointment-select-later-dst-fold", "appointment-rebook-dst-gap",
    )),
    "business-data-batch": frozenset((
        "payout-allocate-partials-and-isolate-overpayment", "warehouse-ingest-fulfillment-manifest-and-assign-lanes",
        "payroll-reconcile-shifts-ending-in-dst-overlap",
    )),
    **{suite: frozenset(cases) for suite, cases in FIRST_PARTY_CASES.items()},
    "intake-decision-tranche": INTAKE_CASE_IDS,
    "cli-files-lifecycle": frozenset(CLI_FILE_IDS),
    "recipes-communications": frozenset(COMMUNICATIONS_IDS.values()),
    "quiet-hours": frozenset(QUIET_HOURS_IDS.values()),
    "cli-support": frozenset(CLI_SUPPORT_IDS.values()),
    "knowledge-package": frozenset(KNOWLEDGE_PACKAGE_IDS.values()),
    "audit-incident": frozenset((AUDIT_INCIDENT_ID,)),
    "setup-pair-policy": frozenset((SETUP_CHOICE_ID, SETUP_PERSONAL_ID, SETUP_AUDIT_ID)),
}
