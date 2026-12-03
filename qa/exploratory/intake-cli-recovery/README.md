# Intake CLI recovery

This cohort runs the released Intake CLI against a disposable signed Linux Engine. Each execution creates a fresh workspace and two actual synthetic members. The collector and peer use separate keys and CLI homes. A second execution creates another workspace with the same category names and independently generated identities and items.

1. Change the collector's personal default. Unqualified JSON lists for the two actors must use their respective defaults and show exactly the expected item. Independent HTTP verifies both actor defaults and category contents.
2. Move a collected item. A peer HTTP read must find the same ID, original snapshot and title in the new category. An unrelated item stays in the old category.
3. Discard and restore. The same item must be hidden from the collected list while discarded, then return to its category. Peer HTTP verifies state and immutable content, a null admission target and an unchanged knowledge-source inventory. This corroborates the existing curator recovery case.

[Tagged terminal Intake contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/use-subkit-from-a-coding-agent.en.md#L99-L114)

On managed Cloud Linux:

```sh
QA_INTAKE_WORKSPACE=primary QA_FIRST_PARTY_DIAGNOSTICS=1 \
  bash qa/task-budget/run.sh /absolute/empty/primary-evidence intake-cli-recovery
QA_INTAKE_WORKSPACE=comparison QA_FIRST_PARTY_DIAGNOSTICS=1 \
  bash qa/task-budget/run.sh /absolute/empty/comparison-evidence intake-cli-recovery
```

Retain `result.json`, `release-verification.json`, `release.json`, redacted `engine.jsonl`, `launcher.json`, and `teardown.json`. An inconclusive assertion needs investigation before a product verdict.
