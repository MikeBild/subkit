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

## Second acceptance rework

Bind R4 expectations to each item and recognize title-named graphics. Extend R6 containment to the monospace design token and exercise HTTP status reasons in the real audit surface. Keep raw HTTP status reasons in its existing technical disclosure. Scan the two standalone AI copy producers recursively (including copy functions), classify verified Desktop error fact labels as technical, and reject duplicate active exceptions. Preserve all earlier negative controls and translation text.

Desktop's err.code, err.url, err.app and err.needs are produced by connect/domain/screens-model.ts, translated by connect/lib/text.ts and passed as technical rows by Connect.tsx and SignInNotice.tsx. The err.tech disclosure title stays visible copy. The newly scanned ai-role-routes.ts contains three pre-existing R8 occurrences (German pilotStatus.price_above_limit; English pilotHint and pilotStatus.price_above_limit); include these in the corrected initial baseline and repin its digest. No other exceptions change.

## Owner change request on f7e5d64

Count visual colored dots per item even without accessible names, and title-only markers. Count native disclosures alongside button disclosures and include all semantic monospace elements. Derive audit technical keys from their rendering data flow: the array passed to TechDetail rows and tech:true facts filtered into TechDetail; reject keys also used in ordinary rendering. Keep the existing verified classifications for other surfaces, copy, and exception ceilings unchanged. Add red fixtures for each escaped variant and both audit copy rules before changing helpers.

## Review of 0ca916c

Exercise Collection's `status` input in both views, treating its adjacent decorative dot and label as one indicator while rejecting a second indicator per item (including state plus status). Preserve the rendered UI. Check disclosure accessible names, including ARIA overrides, in both languages. Extend technical detection to responsive font-mono utilities and computed monospace styling; prove the desktop-only escape in Chromium at 1280px and its clean counterpart at 375px. Add only test fixtures/helpers and this plan; the approved reference and production components remain unchanged.

## Responsive regression correction

Compile Cockpit's real CSS entry through its Vite configuration and Tailwind plugin in a shared test utility. Load that result for both real components and injected responsive negative controls. Count Collection status labels per rendered item in Chromium at 375 and 1280 px; use computed visibility instead of removing .hidden nodes. Keep the existing accessible-name tests. The R6 browser assertion must reject a desktop-only arbitrary monospace utility outside the closed disclosure. Add a non-error change reason regression before narrowing the error-only reason filter. No UI reference changes.

## Review of de35a9f4

Merge current main and keep its release-approved Details title in both locales (the owner's latest instruction supersedes AC-5's old title). Count visible decorative dots alongside text on each real Collection item with compiled Cockpit CSS; coalesce only the first adjacent dot with its label. Exercise duplicate text, StatusDot and Pill controls at 375, 1280 and 1440 × 900. Detect platform named monospace families as well as generic monospace in computed CSS; retain the generic escape and add Courier New. Preserve audit change reasons, disclosure accessibility and interaction checks. No production UI redesign or reference change. Full Audit reference comparison remains release coordination work.

## Binding owner decisions, 2026-12-08 14:44–14:45

Change only audit.run.engine to DE “Workflow {workflow} · von SubKit gestartet” and EN “Workflow {workflow} · started by SubKit”; retain engine trigger and actor storage. R8 scans literal copy with interpolation slots replaced by spaces using the same brace syntax as interpolate; slots are not displayed words. Preserve httpTargetInvalid and its caller. Add surrounding-word controls without exceptions or ceiling growth.

Audit disclosures explicitly use audit.detail.technical: Technisch / Technical. Add an optional disclosureLabel to TechDetail, separate from its report title; all other views retain the default Details. This supersedes both original AC-5's Technische Angaben / Technical details and the interim all-Details instruction. Apply it to AuditKindDetail and Audit timeline's technical facts. Keep closed state, keyboard behavior and containment. Real localized accessibility tests distinguish Audit from DetailPage.

The historical Main.dc.html:676 reference specifies native collapsed details with code inside and a 1440 × 900 preview; the owner explicitly approves its Audit wording. Current implementation retains its existing button disclosure interaction. 375/1280 are functional coverage, not separate reference variants. Full rendered reference comparison remains unverified pending the design runtime; no pixel-equivalence claim.

## Authorized retry: browser entry points

Recover the state/status and supplied-substitution corrections. Move only Chromium test entries into tests/e2e; ordinary component suites retain their DOM checks without browser launches. Share the Collection fixture through a non-test module. Import real production modules and CSS compilation helper from the browser entries so affected selection follows them. Register both paths in the rule table and verify existing shard provisioning without workflow edits. Preserve all label decisions and exceptions.

The browser entries are tests/e2e/calm-state.e2e.test.tsx and tests/e2e/calm-technical.e2e.test.tsx. CALM-R4/R6 retain the ordinary component checks and add these paths. The shared Collection fixture uses relative imports so the repository affected graph can trace Collection changes outside Cockpit's alias scope. Responsive control class strings stay in cockpit-css.test-support.ts, within Tailwind's existing source scan. scripts/calm-browser-selection.test.ts verifies real import-graph reachability, e2e classification and isolated sharding; scripts/browser-provisioning.test.ts executes the existing workflow's install block for selected browser and non-browser shards and a failed install. The workflow itself is unchanged.

## Review of 59ae13427

Use one Chromium layout-aware text traversal for status counting and dot grouping, with opacity checked through ancestors as well as geometry and CSS visibility. Hidden and transparent subtree controls remain positive; responsive painted duplicates remain negative. Retain every translator call's argument set, including empty sets, and scan the rendered text from each use rather than overwriting a key-wide substitution map. Test both caller orders using the actual approvals source. Preserve existing labels, exceptions, browser provisioning and reference scope.

## Review of 6ea98fcf

Count text using its Range geometry and ancestor paint properties, without requiring a box on display:contents wrappers. Retain the element-box predicate for dots. Exercise nested boxless responsive labels and hidden/transparent ancestors in the real CSS browser matrix. Discover production translation callers across Cockpit src instead of four filenames, retaining each call's supplied values. A source-reader seam tests the actual external-approvals and mcp-change-approvals components together in both locales. Unknown expressions remain conservative. No copy, exception, runtime UI, workflow or reference changes.

## Review of 419d0563

Share Chromium text-range visibility between R4 and R6: retain display:contents text, intersect clipping/overflow boundaries, and reject hidden or transparent ancestors. Exercise clipped positive controls and boxless Courier New negative controls through the normal browser entries. Recognize method-form translator calls alongside bare calls, preserving separate argument sets and testing both locales across the real settings components.

AuditTimelinePage's AuditDetail owns the existing All information disclosure; its technical facts are a direct sibling for every event. AuditKindDetail keeps its standalone inline disclosure by default; the full timeline selects external disclosure ownership and includes the raw error reason with the complete technical facts, avoiding duplicate toggles. Preserve the detail query's forbidden/unavailable guards and all ordinary facts and operation actions. The full-page browser fixture uses seeded API state with the actual page, providers, Vite and Cockpit stylesheet, verifies keyboard/focus, hidden accessibility state, and permissions in DE/EN at 375/1280/1440. Reference pixel equivalence remains unverified; the binding Audit wording and actor copy are unchanged.

## Review of 62fd55af

Integrate current main before correction and verify required 8b8b7520 ancestry on the remote head. Keep HTTP status reasons in error-event technical facts, preserving human reasons and change-event behavior. Extend the actual timeline matrix to open ordinary details while Technical is closed and inspect both visible text and the accessibility tree. Discover destructured translator aliases from useI18n bindings, retaining separate supplied arguments per call. Scope incident journey lookups to the sole expanded event; execute its actual selector block against the full-page fixture, asserting execution ID is absent before opening Technical and present afterward. No copy, exception or reference changes.

## Review of 5a9bcdfc

Keep ordinary change chips and facts in proportional text with shared translated field names; put exact changed field identifiers in the existing technical rows. Exercise populated and empty changes in the real page matrix. Resolve translator expressions recursively through TypeScript local binding symbols, including direct hook methods, instance aliases and translator aliases, retaining per-call substitutions. Both exploratory journeys wait for the selected visible event; setup-pair-policy opens ordinary details explicitly. Execute the actual journey blocks against the full-page fixture with a deterministically held list response after document load. Preserve ancestry, copy, exception limits, and pending visual sign-off.

## Review of ebf1c9a3

Use the supplied Main.dc.html:676 block typography (12px/18px monospace, pre-wrap) for Audit technical rows, at every viewport. Retain the shared disclosure controls and other layouts. Measure actual value text ranges in the full timeline, including long IDs, both locales and themes. Resolve the real Cockpit i18n-context import symbol before following hook/context/translator aliases; foreign same-name imports prove no translation binding. Catalogs and exceptions remain unchanged. Full reference pixel comparison remains pending.

## Review of 4a8be6646

Resolve hook imports with TypeScript's module resolver using apps/cockpit/tsconfig.json and the actual caller filename. Compare the resolved module identity with the context source, retaining imported export and lexical binding checks. Pass each discovered production path into the existing per-source analyzer. Test alias and relative imports on the real settings caller with supplied and bare uses in DE/EN, plus foreign-module and shadowing controls. No UI, copy, baseline, workflow or release-session change.

## Review of c41edfd0e

Retain TypeScript module resolution and lexical symbols for namespace imports of the actual context module. Represent the resolved namespace as a binding, resolve its useI18n export through the same member lookup as named imports, and follow local namespace/hook aliases and destructuring. Preserve each call's argument set. Real settings-caller controls cover alias and relative paths in DE/EN with supplied and omitted origin; foreign namespaces, other exports and shadowed parameters must not acquire the context binding. No UI, copy, exception, workflow or reference changes.

## Review of 1ffebc025

Normalize property and element accesses to the same member operation. For element accesses use the TypeScript checker's single string-literal type, including local const keys; unresolved or union keys do not prove a member. Reuse resolved module identity and lexical alias tracking for hook and translator access. Test both import paths against the actual settings caller, supplied and omitted arguments in both locales, plus foreign namespaces and shadowed keys. No UI, copy or baseline changes.

## Review of 5070a99a4

Use the existing TypeScript single-string-literal resolver for translation key arguments as well as member names. Preserve each call's supplied values; unresolved keys do not prove a specific catalog entry. Extend the real settings caller matrix with local constant keys for both module paths and locales, retaining direct literal controls, correct substitutions and lexical shadowing. No UI, copy, exception or reference changes.

## Review of e49edbf6a

Expand a translation argument's finite string-literal union into its possible keys using the existing TypeScript checker. Record the concrete call's values independently for each alternative. Keep single-member binding resolution unchanged; arbitrary strings, unknown types and shadowed dynamic keys prove no catalog key. Exercise the real settings caller's two-key conditional in DE/EN through both import paths, with supplied and omitted origin, alongside existing controls. Preserve all copy, exceptions, UI and review holds.

## Review of e249c638d

Use Cockpit's parsed TypeScript project options and resolving compiler host, retaining supplied source overrides for real-caller tests. Build one program per production scan and share its checker across callers. Imported literal keys and re-exports then use their resolved export types, with the existing finite-alternative and per-call argument rules. Standalone source tests use the same resolving host. Cover imported keys, re-exports and an unrelated identically named export at the actual settings caller in both locales. No copy, exception or UI changes.

Follow aliased export symbols to their value initializers before expanding alternatives; broad catalog-key annotations on generic parameters alone do not prove a concrete key. Cache parsed sources by path and current text across analyses, while sharing one checker across each production scan. Re-read imported content so changing an export cannot leave stale analysis. Retain the normal isolated CI deadline and verify the complete caller suite through that entry.

The first remote CI attempt exceeded the caller file's 150-second deadline and passed on retry. Analyze each language-independent source variant once, then apply both locale assertions to its result. This retains every assertion and source variant while avoiding duplicate project scans; neither the runner deadline nor flaky classification changes.

## Finite parameters and forwarding provenance (owner option 2)

Retain checker-derived finite literal parameter alternatives. Before using an annotation, trace concrete values through resolved local/imported initializers, function returns and arguments, array map inputs and pushed values, and object property projections. Index calls once per program. This specializes admin dialog error arrays and navigation labelKey from their producers without treating a catalog-wide annotation as rendered copy or exempting that type. Keep missing and supplied calls separate. Verify finite parameters/aliases, actual broad forwarders and an injected missing-origin value, the unchanged glossary, and the isolated caller runtime under existing deadlines. No UI, copy or baseline changes.

Keep the import-form matrix in calm-copy-modules.test.ts and the forwarding/binding suite in calm-copy-substitutions.test.ts. Both remain ordinary discovered unit tests with the existing isolated-process deadline; no assertion or retry rule changes. This bounds each independent compiler-heavy matrix after the expanded provenance checks.

## Minimized destructured-parameter correction

Extend only binding elements rooted in parameters: accumulate the static object path and project the matching actual function argument, including shorthand values. JSX component invocations supply their actual props before any parameter-type fallback. Retain finite declared alternatives when no actual call exists. Unrelated local bindings, property accesses and producer fallback behavior remain unchanged. Differential per-call recording against 1657cd31d identifies the two JSX consumers (notifications error and diagnosis note) before extending their parameter inputs; preserve the production key/value records and glossary baseline. Keep plain, renamed/nested, uncalled finite and real settings missing/supplied controls.

## Binding defaults after v560

Keep parameter-only projection and its producer tracing. Record binding initializers at their projection depth: an absent property or an undefined value takes that initializer, while a supplied value overrides it. Test the actual settings helper in both locales with omitted, undefined and explicit alternate keys, with and without origin supplied. Retain the unchanged catalog baseline and isolated caller deadlines.

## Whole-parameter defaults and module-suite runtime after v579

Apply the root parameter initializer at projection depth before binding-element defaults, including absent arguments and explicit undefined. Retain definite-value overrides and each translation call's substitutions. Extend the actual settings regression to all three equivalent invocations with supplied and missing origin.

The import-form matrix analyzes each changed real caller and its resolved dependency graph, combining those records with one unchanged production snapshot after subtracting the original caller records. Two independent full production scans (missing/supplied) assert exact all-key/all-argument multiset equivalence. Retain all ten import-form cases and full glossary baseline coverage; no deadlines, retries or product code changes.

## Review of e3d0dafb9

Plain and destructured parameters share the same effective-argument projection before property traversal. Missing and undefined actual arguments select the declaration initializer; concrete arguments override it. The real settings scalar-default matrix complements the retained object-default matrix with omitted, undefined, explicit default and alternate keys, with and without supplied origin in both locales. No copy, exception or runtime deadline changes.

## Tuple argument normalization

Normalize statically known array/tuple spreads and their local/imported initializers into runtime argument positions before both parameter branches apply shared defaults. Unknown spreads remain unknown, never proven omission. Keep parameter projection and producer tracing unchanged. Compare scanner key results to executed JavaScript for empty tuples, explicit overrides and positional shifts; retain real settings DE/EN supplied/missing controls and existing isolated deadlines.

## Returned fixed tuples

Use the existing TypeScript checker to expand proven fixed, required tuple elements when syntax/initializer tracing cannot resolve a spread expression. Preserve each element's type for key/default resolution; optional and rest shapes remain unresolved. Runtime-oracle and real settings matrices cover returned empty, undefined and overriding tuples with unchanged DE/EN substitutions, baseline and deadlines.

## Mixed required tuple values

Split a type-projected fixed tuple argument's union containing undefined at the shared projection point. Preserve source initializer provenance for ordinary expressions rather than replacing it with their wider annotated type. Resolve each concrete alternative normally and apply the existing initializer only to the undefined alternative. Preserve fixed tuple positions and each translation call's supplied values. Compare both runtime branches to static key/substitution sets, and retain the real settings matrix's DE/EN missing, supplied and definite-override controls. No copy, exception or deadline changes.

## Aliased effective arguments

Follow resolved variable initializers and type-only expression wrappers inside the shared argument projector before delegating scalar key resolution. Retain the default map and cycle guard while following source provenance, so conditional undefined branches behind aliases select the same default as direct expressions. Do not expand arbitrary source types. Extend the runtime two-branch oracle and actual settings DE/EN matrix for direct conditionals, local/chained aliases and retained returned tuples; preserve baseline and process limits.

## Review of 56adeeabf: finite scalar returns

Reuse resolved-signature return discovery in both key resolution and effective-argument projection. Project each returned expression with the existing default map and cycle guard before scalar delegation, so expression bodies, block returns and forwarding calls preserve undefined until defaults apply. Keep source provenance, unknown-string behavior and all caller limits unchanged. Extend the existing settings matrix with select(), alongside direct conditionals, aliases and tuple returns, and compare both runtime branches for expression/block/chained returns. Move the unchanged undefined-initializer cycle control into the argument suite to retain the source-file size limit.

## Review of cd24cdf445: property effective arguments

Keep property projection inside the effective-argument traversal, carrying its default map and cycle guard until the source initializer is evaluated. Dot and statically named element access share the object projection path. The shared ArgumentValue discriminated union distinguishes concrete string values, proven undefined and unresolved inputs: only undefined selects a default, while unknown inputs never invent keys. Preserve actual initializer provenance over broad annotations. Extend the existing two-branch runtime oracle and settings matrix alongside aliases, scalar returns and tuples, including supplied origin, definite overrides and unknown property values. No copy, exception or process-limit changes.

Move the unchanged nested-default control into the argument suite to retain the existing test-file size limit; no assertions or deadlines are removed.

## Review of 28403dcd9

Return discovery preserves bare return statements as proven undefined values, so effective argument projection applies the same default as explicit undefined. Object projection now resolves assignments from last to first: a definite property stops earlier values, while a possibly absent spread retains the earlier assignment. Both ordinary key resolution and default-aware projection share this lookup. Runtime-oracle controls compare both branches, and the real settings matrix includes bare returns and the definite spread override with supplied and missing origin in DE/EN. Copy, exception identities and process limits stay unchanged.

## Review v886

Use the TypeScript binder's HasImplicitReturn completion flag to retain normal block completion as undefined alongside explicit return values. Guaranteed return/throw paths do not add a default. Resolve computed object property names through their single literal type before applying the existing reverse assignment-order projection. Keep optional spreads as alternatives. Runtime-oracle and real settings matrices cover both reproductions, supplied origin and alternate keys; copy and exception identities remain unchanged.

## v907: execute the settings error path

For the deterministic McpChangeApprovals failed-query path, compile the actual current component source and render it with React, the real i18n context and exported production translate function in DE/EN for fixture/other tenants. Only query state is stubbed. Record executed translation keys and supplied names; JavaScript decides nullish and finally semantics. Merge executed observations additively into the production scan, retaining static alternatives at every site, including sampled sites, unexecuted branches, its sibling panel and every other source. Execution of a position does not prove that all of its alternatives were observed. A regression proves an unexecuted conditional still retains its static missing-substitution record. Existing static helper regressions remain; the shared settings matrix also exercises the runtime path. Full production scans prove the ordinary glossary gate observes source mutations. No browser is launched from the unit suite, and no global module mock is installed.

The shared scalar/destructured settings matrix moves unchanged in coverage to calm-copy-settings.test.ts, adding nullish and finally forms and rendered-output checks. Static assertions and runtime execution both cover the existing variants and the nullish/finally control-flow forms. An unknown string is tested with an explicit valid input, without inventing a default or a translator fallback. The full production-scan controls and live regular-glossary probes validate integration, while the existing import and caller matrices remain static breadth coverage.

## v925: retain unsampled call alternatives

Runtime observations are additive evidence, never authority to erase a static key/substitution pair merely because its source position executed. Remove position-based filtering from the production scanner. Preserve unsampled alternatives for both direct conditional keys and defaulted helpers; no tenant list expansion is needed. Correct static nullish projection and escaping return analysis so the earlier nullish/finally runtime controls and definite overwrite controls remain valid without sampled suppression. Return completion composes sequential blocks, branches and finally overrides; unknown inputs remain unresolved. Test the actual settings source in both locales with missing/supplied values, retaining runtime rendering and the complete production baseline. No copy, exception, deadline or UI changes.

## v942 translator argument recording

Normalize fixed translator argument tuples before recording key/substitution pairs, reusing the existing tuple analysis and retaining each conditional tuple as a separate execution alternative. Resolve concrete substitution objects through their source bindings before consulting TypeScript property information, so broad annotations do not discard a known initializer. Unknown values remain distinct from a proven empty object; an observation cannot remove a statically known missing-value alternative.

The runtime-oracle regression compares recorded pairs with executed JavaScript for inline, referenced, nested and conditional tuples and substitution objects. A separate Settings regression uses the actual component and translator in both locales, including the unsampled origin-missing tenant, while the normal gate keeps its existing runtime samples. Ordinary glossary source probes verify the reported missing tuple and supplied reference cases and their opposite controls. Product copy, exception identities, the ceiling, process limits and the visual hold remain unchanged.

## v959 returned translator tuples

Before projecting a call expression to declared tuple element types, reuse the shared escaping-return resolver and normalize each concrete return expression independently. Keep each tuple's key and substitution object together, including conditional returns, block returns, forwarding helpers and finally overrides. Preserve cycle detection and the existing type fallback for calls without an available body. No runtime sampling or catalog-wide exemption replaces static alternatives.

Compare the recorder with JavaScript execution for each returned tuple form. Extend the actual Settings matrix with the unchanged broad Record-annotated v959 helper, missing and supplied origin, and equivalent inline calls in DE/EN. Verify these through the ordinary glossary gate while retaining the prior matrices, catalogs, exception lists and process limits. No product UI or reference changes; draft and visual hold remain.

## v976 returned substitution objects

Use the existing escaping-return resolver for a call used as the substitution values expression before consulting its declared object type, just as tuple normalization already does. Resolve each reachable returned object independently with the existing initializer, conditional, spread and cycle handling. The recorder keeps those alternatives with their translation key; a supplied sibling call or runtime observation cannot remove a concrete missing alternative. Calls without an available body retain the existing unresolved/type fallback.

Extend the JavaScript execution oracle for expression returns, block returns, forwarding, finally overrides, object spread and paired returned tuples containing returned values. Exercise the real Settings error path in DE/EN for the unchanged v976 helper, its equivalent inline conditional and always-supplied controls, including the unsampled origin-missing tenant. Run the ordinary glossary gate on each live missing/supplied form and retain all previous matrices and deadlines. No product text, exception, UI or reference changes; draft and visual hold remain.

## v1000 substitution property provenance

Share the existing concrete property projection with translator values resolution before consulting declared types. Dot and statically named element reads retain concrete initializers, alias/conditional/spread precedence and reachable local returns, including nested containers. Keep each values alternative attached to its translator key and retain unresolved inputs as unresolved; runtime samples remain additive.

Extend the execution oracle for property forms and paired tuples, and the real Settings DE/EN matrix with the unchanged broad Record-annotated property reproducer alongside returned and inline values. Run missing/supplied live probes through the ordinary glossary gate with the supplied sibling intact. Preserve catalogs, baseline, prior matrices, deadlines and visual hold. No product UI or reference changes.

## Destructured substitution bindings

Resolve local object binding elements through their owning initializer and the shared concrete property lookup before using declared types. Preserve renames, nested bindings, computed names, defaults and alias chains as source alternatives, and reuse the projection when a destructured container is itself read through a property. Keep each values alternative attached to its translator key; unresolved inputs and runtime observations retain their existing semantics.

Extend the execution oracle and the real Settings DE/EN matrix with the exact destructured Record-annotated reproducer and its always-supplied counterpart. Verify missing/supplied probes through the ordinary glossary gate with the supplied sibling intact, retain previous caller matrices, and record actual elapsed times without changing deadlines. No copy, exception, UI or reference changes; draft and visual hold remain.

The first pushed correction passed locally but the accumulated translator file exceeded the unchanged 150-second CI deadline on its first attempt (automatic retry passed). Move its unchanged four-form real Settings values matrix into calm-copy-values-settings.test.ts. Keep the execution oracle and translator tuple/call matrices in the original file. Both files retain ordinary discovery, all assertions and the existing process limits; this bounds each file's work without changing failure classifications.

## Forwarded substitution parameters

Share local caller discovery and normalized argument positions with substitution values resolution. Analyze each concrete helper invocation in its own call context so key and values parameters keep their association, including forwarding chains and fixed tuple alternatives. Reuse property/binding projection for parameter containers; preserve defaults, unresolved inputs and cycle guards. Runtime samples remain additive and cannot remove unvisited alternatives.

Add the exact Settings forwarding form and its supplied counterpart to the existing DE/EN rendered matrix. Compare static pairs with a JavaScript execution oracle for plain, aliased, chained, tuple-spread, defaulted and projected values parameters. Run live missing/supplied probes through the ordinary glossary with the supplied sibling intact, retain earlier caller suites and record elapsed times. No copy, baseline, product UI, process limit or visual hold changes.

Parameter dependency is observed through the existing values traversal before expanding caller contexts. Calls with fixed substitution names retain the existing direct path, avoiding unrelated call-graph expansion. Caller lookup caches direct calls and indexes member names before resolving symbols; the regular per-file process deadline and all assertions remain unchanged.

The shared call index and scoped argument bindings live in calm-call-context.test-support.ts. keyProvenance supplies them to translatorArguments and the source recorder. calm-copy-forwarded-values.test.ts covers key/value association against JavaScript execution; calm-copy-values-settings.test.ts retains the existing four forms and adds forwarding on the actual error paragraph. No production call site is changed.

## Typed tuple substitution bindings

Extend shared binding projection to array patterns using the binding's actual index, including omitted slots, then project concrete array elements before consulting declared tuple types. Reuse tuple spread normalization and existing conditional, return, property, default and parameter traversal. Unknown spreads remain unresolved. Keep each substitution alternative attached to its translation key.

Add an execution-oracle matrix for typed bindings, nested patterns, defaults, spreads and forwarding, plus the exact missing/supplied tuple case in the real bilingual Settings matrix. Run ordinary glossary source probes and all previous caller matrices without changing limits, copy or exceptions. Draft and original-reference hold remain unchanged.

## Indexed values and correlated arguments

Resolve numeric literal property names through the shared tuple projection, including constant indexes and nested containers, before broad Record annotations. Keep translation keys and values under the same conditional decisions: enumerate the key's source conditions, then resolve values with those decisions in scope. Conditions use symbol identity and immutable aliases rather than textual equality; unrelated conditions must retain independent alternatives. Unknown inputs and unvisited branches remain conservative.

Compare static pairs against executed JavaScript for numeric index and correlated positive/negative controls. Extend the real bilingual Settings regression in a separate file to preserve existing per-file runtime bounds, keeping earlier forms unchanged. Run the ordinary glossary on live missing/supplied indexed and correlated cases with the supplied sibling intact. Preserve product copy, exceptions, draft and original-reference hold.

Retain the existing finite-key admission rule before selecting branches. A partially known key widened to string remains unresolved; correlation must not manufacture a newly recordable use from its known branch. The retained widened-key regression verifies this boundary alongside the correlated controls.

On the first CI run, the existing Settings and six-form Settings-values files exceeded their unchanged 150-second per-file deadlines before passing automatic retries. Partition Settings into return, default and unvisited-branch suites. Register the unchanged six values cases in two three-form files through a shared test-support function. Preserve every case, assertion, normal discovery path and deadline; do not rely on retries to pass CI.

## Nullish substitution values

Keep null/undefined alternatives distinct from concrete empty objects during translator values resolution. Resolve concrete initializers, bindings, parameters, properties and returns as before; evaluate `??` by retaining non-nullish left alternatives and substituting the right side only for nullish alternatives. Convert nullish values to the existing empty-substitution representation only at the public values boundary. Object spread continues to treat nullish input as empty. This avoids conflating an empty object with a fallback and preserves unvisited concrete branches under broad Record annotations.

Use a JavaScript execution oracle for null, undefined, non-nullish empty/supplied objects, aliases, properties, returned values and nested fallbacks. Add a separate bilingual real Settings matrix for missing and supplied nullish fallbacks so existing file deadlines remain unchanged. Run ordinary glossary probes and all retained caller and contract checks. Copy, exceptions, draft and original visual comparison hold remain unchanged.

## Owner-approved integration with main

The owner decision of 2026-12-13 explicitly grants visual acceptance for S-9. Record this as owner visual approval, not an independently reproduced historical screenshot comparison. Earlier visual-hold notes above describe historical decisions and are superseded by this approval. Preserve all functional decisions, regression cases, exception identities and process limits.

Integrate current main into factory/1087, resolving features/INDEX.md as the union of both entry sets and retaining main’s next free ID. Verify all configured checks, the named Calm UI contracts and retained caller suites on the integrated head, then push for CI and independent functional acceptance through the regular factory path. Do not merge the PR or enable auto-merge.
