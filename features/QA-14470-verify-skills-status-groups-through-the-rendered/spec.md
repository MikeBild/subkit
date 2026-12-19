# QA-14470: Verify Skills status groups through the rendered inventory table

Linux nightly run 49391662562 on product revision `3de7e8d6b` timed out while looking for a button named after a Skill in the Active region. On that revision, the Skills table renders the name as a link.

## User stories

- As a workspace member I want to find each saved Skill under its lifecycle status, so that I can tell which Skills are active and which are drafts.
- As a QA maintainer I want a case verdict backed by rendered rows and an independent inventory read, so that I can identify which Skill is missing or misplaced.

## Acceptance criteria

- AC-1: Through the regular Linux QA entry, `cockpit-skills-status-inventory-group-b` captures the rendered `Active` and `Draft` regions, their accessible table rows and Skill name links, and the independent inventory readback. Each group shows exactly the expected seeded membership by Skill ID and name, with the expected group determined by the independently read status. Proof: journey cockpit-skills-status-inventory-group-b
- AC-2: With the correct pair of groups, the QA CLI writes a `passed` case verdict. With a fixture that places a Skill under the wrong status or omits it, the same CLI writes a `failed` case verdict and names the expected group and the affected Skill, even if the Skill name appears elsewhere.
- AC-3: On the corrected driver, an exact-ID QA CLI run for `cockpit-skills-status-inventory-group-b` writes a receipt containing exactly one case with that ID, a `passed` verdict, verification, and verified cleanup. A complete run of `launcher-cockpit-skills-inventory-b` for the current product writes one result for each of the four existing cases, with independent readback for Unicode search, category filtering, status grouping, and reopening a Skill detail. The run records include the actual results, product pin, driver SHA, and evidence for any case that cannot pass.

## Edge cases

- A Skill name link and a separate open action can point to the same detail. Count the Skill once by its rendered inventory row within the named group.
- When an expected region or row is missing, report the first observed mismatch and identify the expected group and affected Skill. Preserve the observed result and available evidence with the case verdict.

## Out of scope

- Product UI and status grouping behavior, changes that relax membership checks, and reclassification of the historical receipt.

## Decisions

- Scope the changes to QA. Use the rendered inventory table for visible membership and an independent inventory read for expected status. Historical results remain bound to the driver that produced them.

## Open questions

- None.
