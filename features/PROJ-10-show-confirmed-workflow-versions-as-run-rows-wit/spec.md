# PROJ-10: Show confirmed workflow versions as Run rows with who confirmed them and what they cover

## Context
- The contract stays as in `features/UI-24-one-confirmation-at-final-run/spec.md`: one confirmation before the first live run (also for read-only workflows), no run while a confirmation is pending, a valid confirmation is reused, a fresh decision when effects grow, revocation as documented in `apps/engine/src/http/reference/when-subkit-asks.en.md` ("Confirmed workflows, held runs and where you confirm").
- **Settings → Team & costs → Rules** already lists **Confirmed workflows** with name, version, date and **Revoke**, plus **Held runs** (`apps/cockpit/src/features/settings/ui/settings-approvals.tsx`, `apps/cockpit/src/features/settings/model/approval-settings-model.ts`). The list reads `authority_environments.prod` from the workflow list (`apps/engine/src/api/operations/workflow-representation.ts`) and shows only approvals with `ready_for_new_run`.
- The approval record (`apps/engine/src/db/schema/workflows.ts`) already stores `created_by`, `effect_manifest`, `effect_manifest_digest`, `target_constraints`, `valid_until`, `revoked_at`, `revoked_by` and `superseded_by`. The API state has `approved`, `not_yet_valid`, `expired`, `revoked`, `superseded`, `exhausted`, `invalidated` and `unavailable`, but the list does not show who confirmed or what is covered.
- The approval class `runs` (`packages/shared/src/approval-classes.ts`) covers only the tools `rerun_execution` and `abort_task_run`. It is not a rule for workflow version confirmations.
- `needs_confirm` carries a structured `reason` with `class`, `rule_id`, `scope` and `change_url` for Egress and approval classes (#1366). A held workflow run has no such reason today.
- PROJ-9 (#1681) builds one Rules table. Replaces #1369. Follow-up of #1366 and PROJ-9.

Target: Settings

## User stories
- As an administrator, I want to see for each confirmed workflow version who confirmed it and which effects and targets it covers, so that I know what runs without asking.
- As an administrator, I want to see why a workflow asks again, so that I understand which new effect needs my decision.
- As a workspace owner, I want no rule or setting to start a workflow version that nobody confirmed.

## Acceptance criteria
- AC-1: Each confirmed workflow version appears as a Run row in the Rules table from PROJ-9 with workflow name, version, who confirmed it, since when, until when or "until revoked", remaining runs when limited, and the covered effects (reads, writes, targets) from the stored approval. No new storage or migration: the row reads the existing approval record.
- AC-2: **Revoke** on a Run row ends the approval as today; the next run asks again and its writes wait under **Held runs**: after confirm, revoke and a new run, the API returns one held run and one open confirmation. Proof: test apps/engine/src/http/tests/workflow-run-rules.test.ts#AC-2, AC-4: after Revoke a run asks again: one held run, one open confirmation naming the Run row
- AC-3: A workflow whose new version or changed effects need a fresh decision shows a Run row in the state "asks again" with the reason in plain words, for example "writes to a new target: <target>", taken from the difference between the approved and the new effect manifest.
- AC-4: Every `needs_confirm` for a workflow run carries `reason` with `class: "run"`, `rule_id` = the approval id or the workflow id when none exists, `scope: "workflow"` and `change_url` = `/cockpit/settings?area=rules&rule_id=<rule_id>`. The link lands on the Run row as in PROJ-9 AC-5.
- AC-5: Setting the approval class `runs` to `allow` does not start an unconfirmed, revoked, expired or invalidated workflow version. Proof: test apps/engine/src/http/tests/workflow-run-rules.test.ts#AC-5: with runs=allow an
- AC-6: The UI-24 tests pass unchanged.
- AC-7: German and English strings exist for every new text, and the reference `when-subkit-asks` names the new row fields and the `class: "run"` reason in both languages.

## Edge cases
- An approval without a recorded person (`created_by` of a deleted user) shows "former member".
- A workflow with approvals for `dev` and `prod` shows only the `prod` row; `dev` stays out of the Rules table.
- A version that was superseded by a newer confirmed version is not listed.
- Many targets: the row shows the first three and "+n more" with the full list on focus or click.

## Out of scope
- Any change to the UI-24 confirmation contract.
- A general "Run: Don't ask" rule for workflows.
- Reading and proposing rules over MCP, the CLI and HTTP (PROJ-8).

## Decisions
- The existing approval record is the source of the Run row; no new rule type and no migration.
- The approval class `runs` keeps its meaning (rerun and abort) and never replaces a version confirmation.

## Open questions
- None.
