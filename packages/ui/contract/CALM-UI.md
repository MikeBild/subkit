# Calm UI

Eight rules for the Cockpit and the desktop windows. Each rule names the tests that enforce it; [ui-rules.json](ui-rules.json) maps the IDs to those tests. R1–R3 are enforced today; R4–R8 are planned by other workstreams and enter ui-rules.json together with their tests.

| ID | Rule | Enforced by |
|---|---|---|
| R1 | One font source: every CSS entry point imports `packages/ui/src/styles/fonts.css` (bundled Inter, system mono) and declares no font stack of its own. | `apps/cockpit/src/app/token-sync.test.ts`, `apps/cockpit/src/app/pattern-imports.test.ts` |
| R2 | Type roles instead of sizes: title 24, section 16 semibold, body 14, meta 12; no arbitrary `text-[..]`, `leading-[..]` or `tracking-[..]`, nothing below 12px. | `apps/cockpit/src/app/pattern-imports.test.ts`, `apps/cockpit/src/components/cockpit/patterns/patterns.test.tsx`, `apps/cockpit/src/app/token-sync.test.ts` |
| R3 | Every page has the same header: a visible title in the title role, help beside it, actions on the right, the count line directly under the title row. | `apps/cockpit/src/components/cockpit/patterns/patterns.test.tsx`, `apps/cockpit/src/components/cockpit/patterns/page-header-order.test.tsx` |
| R4 | Show each state once: a badge, a sentence or a dot, never two of them. | planned: component tests of the cards and rows |
| R5 | Text budget: a page intro is one sentence at most, a field hint appears only before an action with consequences, and no hint repeats its label. | planned: `apps/cockpit/src/lib/i18n-budget.test.ts` |
| R6 | Three layers, always collapsed: everyday language, then details, then "Technische Angaben"; IDs, slugs, paths, JSON and HTTP codes appear only in the third layer. | planned: `apps/cockpit/src/components/cockpit/patterns/technical-details.test.tsx` |
| R7 | No raw engine text in sentences: every `{reason}`, `{code}` or `{error}` gets a human sentence and a next step; the raw text stays in the third layer. | planned: `apps/cockpit/src/lib/i18n-placeholders.test.ts` |
| R8 | Hide terms of art, never translate them: Engine, Token, Origin, Port, Bundle, Schema, JSON, HTTP and MCP stay out of the first two layers; where a term is needed, it stays English. | planned: `apps/cockpit/src/lib/i18n-glossary.test.ts` (extended, also for `apps/desktop/src/shared/i18n.ts`) |
