# Issue 1352: release mutation completion

Contract: issue #1352, its binding version-provenance comment, and the owner decision of 2026-12-17 narrowing acceptance to parts 1 and 2. No approved spec file exists for this bug.

## Cause

`executeMutationWave` throws after the first rejected batch. A watchdog timeout without a mutation report rejects the shard, preserves its failure record, but prevents subsequent independent batches from starting.

## Parts

1. Preserve batch results and collect subsequent eligible groups after shard failure. Keep worker/resource scheduling, timeout, inventory, closure, runtime binding and union validation intact. Stop on a shared infrastructure sentinel or changed runtime snapshot. Add a product regression exercising the real coordinator and watchdog with a bounded synthetic Stryker process, including 25 groups, retained earlier receipts and rejection of incomplete evidence. Files: `apps/engine/scripts/run-mutation-shards.ts` and its product tests. Validate neighboring provenance/union tests and factory checks.
2. Measure execution overhead on the current commit, especially conversations/spoken-rule. Implement and test a measured optimization that preserves every applicable test and mutation semantics. Do not equate results on main with the original tag. Record before/after timings and runtime binding.
3. Run the entire configured workload from a clean checkout on a release-capable runner. Account for all 25 groups and every target, including the 21 previously unstarted groups. Verify the release checker rejects incomplete/mixed evidence. Report runtime, completeness and score separately, with commit and runtime binding. Tag evidence requires demonstrably identical tag product blobs, tests and runtime; current-branch evidence uses its own SHA.

The owner decision of 2026-12-17 makes parts 1 and 2 independently acceptable. Part 3 is split into follow-up [#1548](https://github.com/MikeBild/subkit/issues/1548); do not launch the full campaign in this task. Completing this scoped repair does not establish that the full release workload fits its resource limits. The follow-up requires a durable runner and separately reports runtime, completeness and score.

## Part 2: target witness ordering

The active target already scopes direct-test hints and kill history, but shard-wide history can still place tests for other targets ahead of its reviewed witnesses. Add target membership as an ordering preference after proven target killers and before shard-wide history. Membership comes from the existing frozen `covers_targets`; it never filters the selected test list. Unknown targets keep the old ordering. Full-closure mode still continues after failure, and surviving mutants still execute every selected test.

A bounded experiment on product/test source from `8eee74418` used Stryker 10.1.1 and Bun 1.4.5 in a separate checkout. It instrumented rule-scope and spoken-rule, ran five rule-scope warm-up mutants followed by all 164 spoken-rule mutants, and executed three real isolated test files: rule-scope, spoken-rule and conversation-status. History was learned from actual test outcomes. Before: 356 test executions, 30.625 seconds. After: 355 executions, 30.001 seconds. All 169 verdicts matched (76 killed, 93 survived). This is a small execution-count improvement; elapsed-time differences at this scale do not establish a sustained throughput gain. This sample is neither a complete conversations run nor release-quality evidence.

The static current-branch inventory still contains 248 targets in 25 groups. Conversations contains 26 targets and 366 statically selected tests at the configured radius; 258 declare spoken-rule membership. Runtime witness additions and external-runtime classification are not included in this diagnostic. The full frozen release manifest remains authoritative.

The remaining performance risk is substantial: surviving mutants still require the entire selected group suite. Do not treat this ordering change as proof that the original six-hour timeout is resolved. Follow-up #1548 still needs the real workload in a clean checkout, all 25 groups and all targets accounted for, exact runtime/commit binding, and a separate runtime/completeness/score report. Additional optimization may be required based on that measurement. No test exclusion, worker-budget increase, timeout increase or mutation-semantic change is authorized by this implementation.

## Rework round 1: complete failure accounting and evidence validation

A watchdog timeout or parent interruption now fails its shard on its own, whether or not Stryker left a partial `mutation.json`; `failure.json` records `timed_out`, `parent_interrupted` and the partial report hash, and no receipt is written. When any shard fails, `failed.json` lists every failed shard and adds `union_errors` from union validation of the shards that did return, so an invalid report beside another failure is still accounted for. No union is published.

`bun run quality release --check` no longer trusts the union's summary. It reloads the run's frozen `wave.json` against the current checkout, requires every wave shard in the union exactly once, rehashes each shard receipt, binds it to the run's validation ticket, runs the existing union validation (run, manifest, source, test and runtime digests, config, report and source hashes), and recomputes the score summary from the shard reports. Missing, substituted or rebound shard evidence fails the check.

## Rework round 2: runtime ticket and snapshot binding

The release check now validates the retained run's `mutation-validation-ticket.json` against its frozen `wave.json` and run directory (wave, run, manifest, freezes, policy, target digest, runtime artifact digest, closure, snapshot path inside the run). It also requires every shard receipt's `runtime_snapshot_sha256` and `runtime_artifact_digest_sha256` to equal the ticket's. It fully re-verifies the referenced runtime snapshot: inventory, manifest digest, per-artifact bytes and digest. It checks the seal file against the ticket's seal digest and its identity, sizes and modes. Device, inode and mtime in the seal are host-local campaign guards; the content digests replace them at check time.

## Rework round 3: retained ticket input bindings

The retained-ticket check also verifies the ticket's own input bindings against the frozen wave and the clean checkout, without host-local file identity: `runtime_inputs`, `closure_files`, `test_paths`, `shards`, `target_inventory` and `patch_inputs` must equal what the wave and checkout produce, and `runtime_input_paths_sha256`, `runtime_input_source_sha256` (also equal to the wave's source freeze), `closure_paths_sha256`, `closure_source_sha256`, `ownership_sha256`, `test_paths_sha256`, `target_inventory_sha256` and `patch_provenance_sha256` are recomputed. A foreign digest or an incomplete inventory fails the release check even when every enclosing hash is refreshed.
