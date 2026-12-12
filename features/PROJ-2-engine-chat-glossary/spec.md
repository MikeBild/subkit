# PROJ-2: Use glossary terms in engine chat replies

## Summary

Use the same terms in engine-written chat replies as in the Cockpit so people can distinguish a trial run from a run that may write and recognize the workflow approval they are being asked to review.

## User stories

- As a workspace member I want chat to use the same run and approval terms as the Cockpit, so that I can tell what was checked, whether anything was written, and what to do next.

## Acceptance criteria

- AC-1: When chat asks whether to save a workflow draft, its replies for the five trial outcomes use `Probe-Run` in German and “trial run” in English. In both languages the reply reports the applicable outcome: the trial succeeded without effects, it failed and saving would be a deliberate exception, it succeeded without effects and kept contents confidential, it was skipped at the person's request and runtime verification is still outstanding, or no effect-free trial has been run for this draft version. The structure-only reply still says that structure was checked, contents were not, and live verification is left to the signed-in person in the Cockpit. The save handoff still says to confirm or decline in the card and that nothing is activated by saving.
- AC-2: When a request to run a workflow returns a preview because writes are held, the chat reply identifies the workflow and says nothing was written. It asks the person to check the workflow's `Freigabe` before a `Run` in German and its “approval” before a “live run” in English. Where the revised German replies address the person, they use the informal second person.
- AC-3: None of the engine reply texts covered by AC-1 and AC-2, or the expected reply text in their unit or integration tests, contains any of the three retired German terms listed in the Acceptance section of issue #1086.
- AC-4: The glossary check applies the existing German and English retired-term rules to the actual engine-authored replies covered by AC-1 and AC-2, including every save outcome and the preview that names the workflow. With a synthetic workflow, temporarily introducing a retired term into any covered reply fails the glossary check for that locale. Each of the three terms referenced in AC-3 fails in German, and the former term “execution authority” fails in English. Restoring compliant reply text makes the check pass again. Existing glossary coverage of non-engine copy remains intact.

## Edge cases

- A save handoff with no preview evidence uses the missing-trial reply in the selected language. It does not imply that a trial succeeded or failed.
- Structure-only verification does not imply that contents were checked. A held-write preview does not imply that anything was written or that checking the approval starts a run.

## Out of scope

- Changes to workflow execution, write suppression, approval, activation, saving, or reply-language selection.
- Policing user messages, model-generated prose, or internal instructions. Synthetic user input may still contain retired terms to verify that the engine understands them.

## Open questions

- None.
