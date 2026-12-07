# UI-25: Enforce the Calm UI contract after the chat-first merge

Make the Calm UI rule table traceable to runnable tests on the post-14.10.0 tree. Add regression coverage for repeated states, technical disclosures, raw engine placeholders and terms of art without rewriting existing copy to clear the checks.

Target: Principles

## User stories

- As a Cockpit user I want each item state shown once and technical details hidden until I ask for them, so that I can scan the interface without duplicate or technical noise.
- As a SubKit maintainer I want each Calm UI rule backed by a runnable check, so that new violations are caught without expanding exceptions for existing copy.

## Acceptance criteria

- AC-1: `packages/ui/contract/CALM-UI.md` names at least one existing test file for each rule R1–R9, marks none as planned, and lists the same tests per rule as the corresponding entries in `ui-rules.json`.
- AC-2: `CALM-UI.md` links to `TARGET.md` as the target picture, and TARGET's “Visual over text” principle refers back to R4 and R5.
- AC-3: The R5 row names the existing `apps/cockpit/src/lib/i18n-budget.test.ts`; the R6 and R7 rows name their current enforcing tests, the R6 DetailPage reference is `packages/ui/src/templates/detail-page.tsx`, and the Calm UI contract no longer references the deleted `side-panel-model`.
- AC-4: The R4 component check passes for Collection in tile and row views and for EntityCell when each displayed item state appears as exactly one badge, sentence or dot. It rejects a fixture that presents the same item state in two of those forms.
- AC-5: The R6 component checks pass for DetailPage and `apps/cockpit/src/features/audit/ui/audit-kind-detail.tsx` when technical content is behind one disclosure per rendered surface, closed on initial render, named “Technische Angaben” in German and “Technical details” in English. Opening it reveals the technical content. The checks reject fixtures with an expanded-by-default or misnamed disclosure, or monospace or code content outside it.
- AC-6: The R7 check passes on the current German and English copy in the Cockpit i18n catalogs, including the engine-sentence and model-failure copy, and the desktop catalog. Outside the baseline exceptions, it accepts raw `{reason}`, `{code}` and `{error}` placeholders only in technical keys. It rejects fixtures that insert any of the three into nontechnical copy.
- AC-7: The R8 check in `i18n-glossary.test.ts` passes on the current German and English copy, including `apps/desktop/src/shared/i18n.ts`. Outside the baseline exceptions, it rejects fixtures that add Engine, Token, Origin, Port, Bundle, Schema, JSON, HTTP or MCP to layer 1 (everyday language) or layer 2 (details) copy in Cockpit or Desktop. The terms may appear untranslated in layer 3 (technical details).
- AC-8: The R7 and R8 allowlists initially contain only violations present in the current copy, with no copy rewrites to eliminate those violations. The allowlist tests reject a newly added exception, even if it matches a new violation, and require removal of an exception when its violation is fixed or deleted.
- AC-9: The R4, R6, R7 and R8 checks pass in the normal test run against the post-merge sources and detect their deliberate violations in isolated fixtures without leaving the normal run failing.

## Edge cases

- Different states on different items in the same Collection are not duplicates. An item without a state does not need a state indicator.
- A detail view with no technical content does not need an empty technical disclosure. Closing a disclosure hides its technical content again.
- An allowed violation in one catalog, key or language does not exempt a new violation elsewhere. Technical copy that complies with R7 or R8 does not need an exception.

## Out of scope

- The old side panel (“Arbeitskontext”), overview page and old sidebar navigation.
- Rewriting existing R7 or R8 copy, redesigning the tested surfaces or changing the rules already enforced by R1–R3, R5 and R9.

## Open questions

- None.
