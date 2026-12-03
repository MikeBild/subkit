# QA-1: Automate 2 desktop journeys

## Summary

Turn 2 specified desktop journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/desktop/<journey>.md`.

## Journeys

### 1. `desktop-correct-malformed-invitation-input`

- Who: Desktop-Benutzer
- Given: Gehostetes arm64 macOS, signiertes DMG, isoliertes Profil. Kein gültiger Server und keine Einladungseinlösung.
- When: Einladungsformular nativ öffnen, unvollständigen Wert absenden und ersetzen.
- Read back through: Signiertes macOS Desktop
- Then:
  - Desktop erklärt die ungültige Eingabe und akzeptiert Ersatztext.

### 2. `desktop-language-persists`

- Who: Desktop user
- Given: Hosted Apple Silicon Mac with signed v12.1.6 application and isolated profile. Other native cases have separate outcomes.
- When: Change the visible language selection, quit, reopen the same disposable profile in another process and restore the original selection
- Read back through: Signed macOS Desktop Settings via native Accessibility
- Then:
  - Nach einem vollständigen Neustart in einem anderen Prozess ist dieselbe im Profil gewählte Sprache markiert. Die ursprüngliche Sprachauswahl lässt sich anschließend wiederherstellen.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `desktop-correct-malformed-invitation-input` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `desktop-language-persists` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.
