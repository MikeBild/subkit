# UI-25 design

## Components and edges

Keep product behavior and copy unchanged. Add Bun regression tests beside the current UI and Cockpit tests. Render real Collection, EntityCell, DetailPage and AuditKindDetail components, using the existing providers and technical disclosure. Test-only DOM validators inspect rendered output; isolated violating fixtures exercise those same validators.

## Inputs and triggers

- `packages/ui/src/organisms/collection.tsx`: Collection renders Tile/Row from CollectionEntry and the collection hook model.
- `packages/ui/src/molecules/entity-cell.tsx`: metadata supplies an optional state.
- `packages/ui/src/templates/detail-page.tsx`: callers compose children and aside; technical content uses the existing TechDetail component.
- `apps/cockpit/src/features/audit/ui/audit-kind-detail.tsx`: error entries render TechDetail with the translated audit technical title.
- `apps/cockpit/src/lib/i18n.ts`: CATALOGS includes engine-sentence and model-failure catalogs.
- `apps/desktop/src/shared/i18n.ts`: dictionary(locale) returns all desktop messages.
- Existing Bun test discovery runs the new test files.

## Pure test helpers

Copy violations take catalog, locale, key and text and return stable exception identities. An explicit catalog-scoped set of keys, traced to technical disclosure content at the rendering sites, qualifies as layer three. Key spelling does not classify a layer; disclosure titles and playbook assurance sentences remain visible copy. Shared keys remain nontechnical. A frozen baseline bounds active exceptions; equality with current violations rejects stale entries. Tests reject added exceptions even when matching a new violation.

## Test plan

- AC-1–3: compare table test paths to JSON, require files to exist, check cross-links and current references.
- AC-4: render both Collection views and EntityCell, detect repeated state in isolated bad markup; include absent and different states.
- AC-5: inspect initial disclosure name/count and technical containment, exercise open/close, and reject open, misnamed and escaped-code fixtures in both languages.
- AC-6–8: inspect actual Cockpit and Desktop dictionaries, detect every forbidden placeholder/term in fixtures, and prove scoped, shrinking baselines.
- AC-9: run focused tests and repository checks; no intentional failure remains in the suite.

## Decisions

Use existing Bun and DOM tooling, no dependency additions. Do not rewrite existing copy. Keep test helpers outside runtime modules.

## Acceptance rework

R4 counts visible aria-hidden text and named dots; only visually hidden markup is excluded. R6 checks containment in TechDetail's conditional data-layout content panel, not the toggle wrapper, including open-state siblings. R7/R8 use the exact verified Cockpit keys in calm-copy-technical.test-support.ts, with source paths mapped to each entry; Desktop gets no implicit exemptions. Remove the thirteen compliant disclosure-copy entries from both R8 lists and repin the reduced ceiling. Negative controls reproduce every acceptance finding in both locales. No runtime or translation changes are required.
