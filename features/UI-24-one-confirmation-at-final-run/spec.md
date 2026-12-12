# UI-24: One confirmation at the final run

Everything before the final run of a new creation happens without asking: the connector draft, the dry run and saving the draft; public connectors move to production together with the approval. The person confirms exactly once, at the final run, by a click, a typed yes or a workspace approval rule that covers every effect. That one confirmation saves the creation, turns it on in production until revoked and runs it once, and the audit records how it was confirmed. No effect that writes to an external system runs without such a confirmation. This follows the owner decision of 2026-12-07; criteria marked #1170 ship with that pull request, criteria marked target 14.11.1 follow in that release.

Target: Principles; Chat

## User stories

- As a workspace member I want SubKit to prepare a workflow without asking me anything, so that I only decide once, when it is ready to run.
- As a workspace member I want one click or a short typed yes to save, turn on and run my new workflow, so that I see its first result right away.
- As a workspace admin I want a workspace approval rule to confirm the final runs it covers, so that routine creations need no click.
- As a workspace owner I want nothing that writes to an external system to run without a human confirmation, so that a creation never breaks anything without asking.

## Acceptance criteria

- AC-1: Before the final-run card no card or question appears, and the draft is listed in Workflows as an inactive version. Proof: journey chat-first-draft-saved-automatically-before-final-run; journey chat-first-14-final-run-card-saves-turns-on-and-runs-in-one-click
- AC-2: One click on "Save and run now" leaves the workflow active in production with an authority without end date and exactly one execution, and the chat continues with a result card; the count of human interactions equals 1 (#1170). Proof: journey chat-first-14-final-run-card-saves-turns-on-and-runs-in-one-click
- AC-3: With exactly one open final-run card, a typed "ja", "yes", "passt", "los" or "mach" confirms it like a click, and the audit records approval_source typed (#1170). Proof: journey chat-first-15-typed-yes-confirms-the-single-final-run-card
- AC-4: With two open final-run cards, a typed "ja" confirms neither, SubKit shows one choice card that lists both, and only the picked workflow is confirmed (#1170). Proof: journey chat-first-15-typed-yes-with-two-final-run-cards-asks-once
- AC-5: A typed "nur speichern" or "only save", and a bare "speichern" or "save", save the draft only: no authority and no execution are created (#1170). Proof: journey chat-first-15-typed-yes-confirms-the-single-final-run-card
- AC-6: A workspace approval rule that covers every effect confirms the final-run card right after the dry run, the count of human interactions equals 0, and the audit records approval_source rule with the rule ids and the rule revision (#1170). Proof: journey chat-first-16-workspace-rule-confirms-the-final-run
- AC-7: A workspace approval rule that misses one effect leaves the final-run card open, and the write target receives no request before a human confirmation. Proof: journey chat-first-16-rule-that-misses-an-effect-keeps-the-card-open
- AC-8: A read-only workflow shows a final-run card that asks for one confirmation at its first run (#1170). Proof: journey chat-first-17-read-only-workflow-confirmed-once-then-runs-freely
- AC-9: After the confirmation, runs of the confirmed version started from the chat, with "Run" and by the schedule each create an execution without a card or an Inbox approval (#1170). Proof: journey chat-first-17-read-only-workflow-confirmed-once-then-runs-freely; journey chat-first-18-confirmed-write-runs-on-schedule-without-a-new-question
- AC-10: A workflow whose final-run card is still open has no execution after a chat request to run it or after its schedule time. Proof: journey chat-first-17-read-only-workflow-without-confirmation-does-not-run
- AC-11: Without a click, a typed yes on the final-run card or a covering rule, the write fixture receives 0 requests from the chat, the schedule, a Slack thread and an MCP run_workflow call. Proof: journey chat-first-18-write-never-executes-without-confirmation
- AC-12: A version whose effects grow beyond the confirmed ones shows one final-run card again, and the new write target receives no request until it is confirmed. Proof: journey chat-first-18-confirmed-write-runs-on-schedule-without-a-new-question
- AC-13: A public connector created during the creation moves to production with the confirmation, and the final-run card shows "Moves 1 public Connector to production" with its name (#1170). Proof: journey chat-first-19-public-connector-promoted-with-the-final-run
- AC-14: The audit records approval_source click, typed or rule on workflow.review_completed and workflow.authority_granted (#1170). Proof: journey chat-first-10-audit-shows-approval-from-first-turn
- AC-15: An expired card says that nothing was changed and offers "Ask again" (German UI "Neu anfragen"), and its click shows a fresh card. Proof: journey chat-first-14-expired-final-run-card-asks-again
- AC-16: After an OAuth sign-in started from the chat, the chat continues by itself without a typed message. Proof: journey chat-first-02-gmail-oauth-inline-same-card
- AC-17: A request that names a real address such as me@firma.de or test@example.com shows that address as the recipient on the final-run card, and the agent asks no question about a placeholder.
- AC-18: A promote_connector call over MCP or the HTTP API outside an approval returns that a confirmation is required, and the connector stays in test until a person confirms (target 14.11.1). Proof: journey chat-first-19-standalone-promote-outside-an-approval-asks
- AC-19: After turning a workflow on without a run (workflow page or API), no second run card appears, and the next scheduled run executes on the same grant (target 14.11.1). Proof: journey chat-first-18-confirmed-write-runs-on-schedule-without-a-new-question
- AC-20: A click or a typed yes on the final-run card in Slack, Google Chat, Telegram, MCP or the CLI saves, turns on and runs once, and the audit records its approval_source; until then a typed yes there saves the draft only (target 14.11.1). Proof: journey chat-first-12-same-approval-card-in-slack-and-telegram
- AC-21: With a local or unchecked model no per-write pause appears during a creation, and the final-run card shows the model-trust reason (target 14.11.1). Proof: journey chat-first-18-write-never-executes-without-confirmation
- AC-22: The preview judge verdict shows on the final-run card as advice, and a failing verdict does not block the save (target 14.11.1).

## Edge cases

- In a workspace that needs two people, the confirmation saves the workflow and the card says that a second person still has to approve before it runs.
- A version whose effects shrink, for example by removing one write target, keeps running on the existing grant without a new card.
- Revoking the grant stops the scheduled runs; the next run asks again.
- A write outside a creation, such as a held write of an agent or a standalone MCP call, keeps its own card or approval link.

## Out of scope

- The layout of the final-run card in the Cockpit; see UI-14.
- Removing the old review dialog, the dock prompts and the deprecated respond routes after #1170.

## Open questions

- None.
