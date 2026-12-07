# PROJ-2 design

- Components: update only reply wording in engine `handoff-summary.ts` and
  `core/fast-path.ts`, plus their unit/integration expectations. Extend the existing
  Cockpit glossary test with actual engine replies; retain all catalog checks.
- Types/functions: reuse `handoffSummary({ locale, handoff, evidence })` and
  `runReply(slug, userMessage, run, heldPreviewCode)` without changing signatures.
- Inputs/triggers: `conversations/loop/closing.ts:63` renders save handoffs;
  `conversations/fast-path/run.ts:124` renders run results. Tests call these same
  pure producers with all six evidence values, absent evidence, and a succeeded
  run carrying a held-write warning and a synthetic workflow name.
- Edges: no new I/O, dependencies, execution or approval decisions.
- AC-1: table-driven bilingual outcome assertions preserve effects, confidentiality,
  structure-only limitations, missing verification and the save-card next step.
- AC-2: existing held-preview unit/integration tests retain held/ok semantics and
  assert the revised Run/Freigabe and live run/approval wording.
- AC-3: search expected replies and update stale expectations; preserve synthetic
  user inputs and internal instructions as explicitly out of scope.
- AC-4: apply the existing retired regex arrays to each real rendered reply.
  Add the missing German Live-Lauf rule. Temporarily mutate each covered
  reply/locale and verify the glossary test fails, then restore and rerun.
- Decision: reuse the existing glossary test instead of copying rules into a
  separate engine test, preventing the two rule sets from drifting.
