# Issue 1352: release mutation completion

Contract: issue #1352 and its binding version-provenance comment. No approved spec file exists for this bug.

## Cause

`executeMutationWave` throws after the first rejected batch. A watchdog timeout without a mutation report rejects the shard, preserves its failure record, but prevents subsequent independent batches from starting.

## Parts

1. Preserve batch results and collect subsequent eligible groups after shard failure. Keep worker/resource scheduling, timeout, inventory, closure, runtime binding and union validation intact. Stop on a shared infrastructure sentinel or changed runtime snapshot. Add a product regression exercising the real coordinator and watchdog with a bounded synthetic Stryker process, including 25 groups, retained earlier receipts and rejection of incomplete evidence. Files: `apps/engine/scripts/run-mutation-shards.ts` and its product tests. Validate neighboring provenance/union tests and factory checks.
2. Measure execution overhead on the current commit, especially conversations/spoken-rule. Implement and test a measured optimization that preserves every applicable test and mutation semantics. Do not equate results on main with the original tag. Record before/after timings and runtime binding.
3. Run the entire configured workload from a clean checkout on a release-capable runner. Account for all 25 groups and every target, including the 21 previously unstarted groups. Verify the release checker rejects incomplete/mixed evidence. Report runtime, completeness and score separately, with commit and runtime binding. Tag evidence requires demonstrably identical tag product blobs, tests and runtime; current-branch evidence uses its own SHA.

Part 1 is independently shippable but does not establish that the full release workload fits its resource limits. Parts 2–3 remain required before reporting built. A multi-hour campaign cannot fit in a one-hour factory job; continue after a coherent green part rather than claiming completion from synthetic tests.
