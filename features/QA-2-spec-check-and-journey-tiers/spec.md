# QA-2: Spec check and journey tiers

A cheap, deterministic check lints every feature spec with the SoFaKit rules, checks the feature index, traces every acceptance criterion to its proof and makes sure every screen of the UI target is specified. Journeys carry a tier, so a change runs smoke journeys first.

## User stories

- As a factory job I want to know within seconds whether the specs are complete and traceable, so that I reject a broken spec before building it.
- As a factory job I want to run journeys by tier, so that I check a change with the smoke tier first.

## Acceptance criteria

- AC-1: `bun qa/runner/cli.ts features` reports a spec without the section "Edge cases" with the SoFaKit message and exits 1. Proof: test qa/runner/core/feature-check.test.ts#a spec with a missing section fails with the SoFaKit message
- AC-2: An acceptance criterion of a "Built" spec without a proof is reported with its id. Proof: test qa/runner/core/feature-check.test.ts#a built spec needs a proof for every criterion
- AC-3: A proof that names a missing file, a missing story export or an unknown journey prints a problem with that name. Proof: test qa/runner/core/feature-check.test.ts#every named proof must exist
- AC-4: A criterion whose text before its proof has no observable result is reported, even when the proof path contains digits. Proof: test qa/runner/core/feature-check.test.ts#the claim before the proof must be observable on its own
- AC-5: A folder without an index row, a duplicate id or a "Next free ID" that is already taken is reported. Proof: test qa/runner/core/feature-check.test.ts#the index matches the folders and the next free id
- AC-6: A section of the UI target that no spec names in its Target line prints a problem with the section name. Proof: test qa/runner/core/feature-check.test.ts#every target screen is named by a spec
- AC-7: The mirrored rules contain the exact SoFaKit regular expressions. Proof: test qa/runner/core/feature-check.test.ts#the mirrored rules match SoFaKit
- AC-8: The spec that the journey growth writes returns no problems from the check. Proof: test qa/runner/core/feature-check.test.ts#a grown journey spec passes the check
- AC-9: An unknown tier in the catalog is rejected when the catalog is parsed. Proof: test qa/runner/core/tier.test.ts#an unknown tier is rejected

## Edge cases

- A "Spec ready" spec may name no proof, but a proof it names must exist.
- An untagged journey counts as tier "full", so a run without a tier keeps its selection.

## Out of scope

- Judging the content of a spec with an LLM; SoFaKit does that in its check phase.

## Open questions

- None.
