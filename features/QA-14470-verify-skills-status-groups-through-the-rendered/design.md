# QA-14470 design

QA-only change. No product file, catalog criterion or historical receipt changes.

## Cause

`cockpit-skills-status-inventory-group-b` in `qa/exploratory/cockpit-skills-inventory-b/journey.mjs`
waited for `getByRole('button', {name: title})` inside each status region and read
`listitem button span[title]`. Since the Skills usage table, `SkillsTable` renders each Skill as a
table row whose name is a link (`kn-skills-name`) next to a separate `Open` link to the same detail.
The button never appears, so the case timed out (`inconclusive`) instead of reading membership.

## Components

- `cases.mjs` (pure core):
  - `expectedStatusGroups(inventory)` maps the independently read inventory (`GET /v1/skills` as the
    member key) to `{Active: [{id, title}], Draft: [...]}` by `status`.
  - `statusGroupMismatch(observed, expected)` returns the first mismatch as a sentence naming the
    expected group and the affected Skill (ID and name), or `null`. Missing region, missing row,
    Skill in the wrong group, duplicate row, row without a name link, extra row and a name/ID that
    disagree all fail. A name found elsewhere never satisfies membership: rows are matched by the
    link's detail ID and text within the group's own table.
  - `assertStatusGroups(observed, expected)` throws an `AssertionError` with that sentence so the
    existing `goal()` records `failed`.
- `journey.mjs` (imperative shell): after choosing the `status` segment and letting React paint,
  read for each expected group label the `region` with that exact name, its table's body rows and,
  per row, the visible `kn-skills-name` link (text + detail ID from `href`). The `Open` action is not
  counted, so one row counts once. Missing regions are recorded as `null`. No wait for an expected
  element: a bounded observation (10 s, ends when the observation equals the expectation) keeps the
  final observation as evidence. `row.actual` keeps the observed groups, the readback
  (`id`, `title`, `status`) and the screenshot is taken before the verdict.

## Tests

- `qa/runner/skills-status-harness.test.ts` (pure): correct groups pass; swapped, missing,
  misplaced-with-name-elsewhere, duplicate, extra, missing region, name/ID mismatch fail and name the
  group and Skill.
- `qa/runner/skills-status-browser.test.ts`: executes the shipped goal callback of the journey
  against rendered fixtures in Chromium (status grouping with name link + Open action) and checks the
  recorded case status (`passed`/`failed`), the error naming group and Skill, and `verdictFor`.
- AC-3 (the live exact-ID run and the full current suite) needs the Docker launcher; it runs on the
  Docker runner with `bun qa/runner/cli.ts run --target main --only cockpit-skills-status-inventory-group-b`.
  Case ID, exact-ID selection (`casesForRun`), cleanup, evidence and the other three cases stay as they are.
