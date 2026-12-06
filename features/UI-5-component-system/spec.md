# UI-5: Component system: Storybook, Atomic gates and story coverage

`packages/ui` is an Atomic Design library with a story for every component. Gates keep the imports pointing down, keep data fetching out of the library, and make every new component bring its story. Shared contracts give the Cockpit branded ids, `LoadState` and `Result`.

Target: Principles

## User stories

- As a SubKit developer I want every component to have a story with its states, so that I can find and reuse it before building a new one.
- As a SubKit developer I want the build to fail when an import points up the Atomic levels, so that the library stays layered.

## Acceptance criteria

- AC-1: Every component file in `packages/ui` and in a feature `ui` folder has a sibling story, except the files on the listed debt list. Proof: test apps/cockpit/src/app/story-coverage.test.ts#a component file in packages/ui or a feature's ui has a sibling story
- AC-2: A file on the debt list that gains a story fails the test until it leaves the list, and the list count never grows. Proof: test apps/cockpit/src/app/story-coverage.test.ts#the list only shrinks
- AC-3: An import in `packages/ui` that points up the Atomic levels fails the architecture test. Proof: test apps/cockpit/src/app/architecture.test.ts#packages/ui imports point down the Atomic levels, relative paths included
- AC-4: An import of a router, a server-state library or an HTTP client in `packages/ui` fails the architecture test. Proof: test apps/cockpit/src/app/architecture.test.ts#packages/ui uses no router, no server-state library and no HTTP client
- AC-5: A network call in `packages/ui` fails the architecture test. Proof: test apps/cockpit/src/app/architecture.test.ts#packages/ui makes no network calls
- AC-6: Biome reports an error for a broken hook rule in every React source. Proof: test apps/cockpit/src/app/architecture.test.ts#Biome checks the hook rules in every React source
- AC-7: `bun run verify ui` builds Storybook outside the repository and runs every story test, and the profiles "static", "full" and "release" include it. Proof: test scripts/__tests__/commands.test.ts#the ui check builds Storybook outside the repo
- AC-8: Every entity kind shows an icon, a token and a label in both languages. Proof: test packages/ui/src/test/flow-vocabulary.test.ts#every entity kind has an icon, a token and a label in both languages
- AC-9: `tokens.css` defines every role token in light and dark mode. Proof: test packages/ui/src/test/flow-vocabulary.test.ts#tokens.css defines every role token in light and dark
- AC-10: `matchLoadState` calls exactly the handler of the current status. Proof: test packages/shared/src/load-state.test.ts#matchLoadState calls exactly the matching handler
- AC-11: `andThen` on a `Result` stops at the first failure and returns it. Proof: test packages/shared/src/result.test.ts#andThen chains until the first failure
- AC-12: A throwing branded-id constructor returns the same string or throws a TypeError. Proof: test packages/shared/src/ids.test.ts#throwing constructors return the same string or throw a TypeError
- AC-13: The collection state written to URL parameters returns the same state when read back, and unknown values are ignored. Proof: test packages/ui/src/test/collection.test.ts#the state round-trips through URL parameters and ignores unknown values

## Edge cases

- A story for a component that needs a domain type uses sample data from `packages/ui/src/test`, never a type from an app.
- A story with the tag "visual" is compared against its screenshot baseline in light and dark, German and English.

## Out of scope

- Replacing Radix components without a reproduced defect.

## Open questions

- None.
