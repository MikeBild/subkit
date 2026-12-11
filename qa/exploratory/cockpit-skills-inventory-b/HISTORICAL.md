# Historical Skills name sorting

Issue #1354's binding owner decision separates the v14.9.2 sortable Skill header
from the current contract. Commit 66e7e17fd introduced Collection in v14.10.0.
The owner-authenticated Main.dc.html (version 1796457429-fa77, SHA-256
abbc51a461e26cb3f266c8141a0c8c7bc75c5c09363202a2c6a0e37155a1e7b8) has a plain-text
heading at line 738; #1356 owns the current table and 14-day usage.

The catalog puts only the name-sort case in a release-only suite restricted to
v14.9.2. The normal inventory suite executes the other five cases unchanged.
The historical suite runs only sorting, so neighboring failures cannot make its
receipt inconclusive. The common engine-log verifier still checks every recorded
HTTP call; a passing case alone is insufficient.

On a Docker-capable runner with access to signed release assets:

```sh
bun qa/runner/cli.ts run --target v14.9.2 --only cockpit-skills-inventory-name-sort-b
```

Inspect both the case's `first`/`second` names and the enclosing `result.json`:
the two fixture titles must reverse order with unchanged membership, status must
be passed, and `engine_log_missing` must be empty. Release signature verification,
binary digest verification and reservation commit matching remain mandatory.
No current-product pass or complete visual match follows from this historical run.
Owner-reported run 48724386144 had an inconclusive enclosing receipt.

The independent replay commits 6e6f2e69c and d02027c2d/5e9d979c0 were inspected.
This harness uses their table-scoped title extraction and selected-case receipt
principle, with selection limited by the catalog's historical/current split.
It does not import their unrelated inventory or column-menu changes.
