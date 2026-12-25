# QA-9 design: automate 2 desktop journeys

## Binding decisions

- Owner answer (2026-12-17, option 1): both journeys run against the signed macOS arm64 release that the
  nightly Desktop shard resolves (`desktop-nightly`, `subjects: ["release"]`). v12.1.6 is historical context.
  Receipts record the tested tag and commit; local replay is
  `bun qa/runner/cli.ts run --target <signed-tag> --platform macos-arm64 --only <id>`.
- `desktop-language-persists` reuses the shared #1017 case. It is merged on `main`: catalog entry with English
  criteria, `status: automated`, `suite: desktop-nightly`, harness `qa/desktop/nightly/journeys.py`
  (`check_language_persistence`). No new code for it; this issue only verifies the registration.
- Audit rows: only remaining reductions of `qa/journeys/catalog.json` and
  `qa/journeys/desktop/desktop-language-persists.md` in `apps/engine/scripts/audit/allowlists/german-text.txt`
  may change outside `qa/`. Measured on the merged catalog, see "Audit" below.

## Where the capture journey lives

`chat-first-11-tray-capture-to-inbox-to-chat` becomes one more case in the existing `desktop-nightly` suite
(`qa/desktop/nightly/local.py` → `run.py`). That suite already:

- verifies and mounts the signed DMG, checks the bundle version and signature, isolates the profile;
- exits 77 (runner verdict `blocked`) when the host is not Apple Silicon macOS with Accessibility;
- starts the bundled Engine fixture with the QA OIDC provider (`signin_fixture=True`, `QA_SIGNIN_*`) and
  signs the Desktop in through the browser (as in `desktop-signin-keeps-session-not-password`);
- has an operator API key for that fixture and mints person-owned, short-lived reader keys (as
  `vault_native.run_chat` does), which gives the independent HTTP channel. The operator key is the bootstrap
  workspace key the sign-in fixture hands over as `QA_SIGNIN_READBACK_KEY` (bug #1581). That key belongs to the
  workspace's system account (`apps/engine/src/onboarding/bootstrap.ts` consume), so its `whoami` is not the
  person (hosted run 50800257285): the person is the workspace user with the OIDC fixture's email
  `desktop-fixture@example.test` (`GET /v1/identity/users`, exactly one match), or the `whoami` itself when a
  key ever answers `kind: user`. Admins may issue keys for any user (`identity.api_key.issue`, adminOrSelf).
  `bundled-server-oidc/config/vault-setup.json`
  (written only with `QA_VAULT_NIGHTLY=1`) remains the fallback with its recorded `user_id`.

### Steps (native, Swift driver ops that exist today)

1. Phase 0: sign in through the browser. The continuation after the browser sign-in follows what SubKit shows
   (`journeys.onboarding_after_signin`): wait for “Allow notifications” or “Device registered”, probe whether the
   notifications page is shown, and only then decline it and the Diagnostics page (steps marked `"when":
   "notifications_page"`, run by `run.py` `run_continuation` in separate driver runs and recorded as `skipped`
   otherwise). Then assert “Device registered”. These pages are setup, not a criterion: v14.18.6 goes straight to
   “Step 4 of 4” / “Device registered”, and hosted run 51761157137 failed there although all criteria held.
2. Phase 1 (relaunched, signed in): `tray_open` → capture the menu titles (`menu_signed_in`).
3. `tray_press` the documented capture entry **Quick note …**, wait for “What do you want to capture?”,
   `type` a unique synthetic note `QA-9 capture <run id>`, `key` ⌘↩, then assert that the quick note window
   has closed (`absent_text` “What do you want to capture?” after 4 s). “Note in the inbox” is only the title
   of a silent macOS notification (`shell-ui.ts` `announceSent`), never text in a SubKit window, and this
   journey declines notifications during sign-in, so the driver cannot read it (hosted run 50821659479 failed
   there although the note was stored). A sent note closes the window after `SENT_CLOSE_MS` (900 ms); a failed
   send keeps it open with an alert. Steps 4 and the HTTP readback prove that the note arrived.
4. `tray_press` **Inbox (n)**, wait for the note title in the window (within seconds; timestamped).
5. Open the item, press the chat action from the item, wait for the conversation with the `@` reference.
   The item detail opens on the **Content** tab for a fresh capture (no review status, no open proposal), and
   **Review in chat** is rendered only in the **Review** tab panel (`inbox.tsx`; Radix renders only the active
   panel). So the journey pointer-clicks the **Review** tab (AX role tab/radio, label may carry a `· n` count)
   before it waits for and presses **Review in chat**, as the guide does (collect-ideas….en.md:58, :95).
   Hosted run 51105038676 failed at “item opened” without this step.

### Readback (independent channel)

A person-owned reader key, never the Desktop session:

- `GET /v1/intake/items?q=<unique text>` → exactly one item, origin note, created after the capture step,
  latency between the capture keystroke and the first readback that finds it.
- `GET` the conversation the Desktop opened (newest conversation of the person after the chat step) and
  check that its first message references the item id (`@` reference).

### Verdict (pure function `check_tray_capture(ctx)`)

| Criterion | Assertion |
| --- | --- |
| tray entries | menu titles contain a connection-state line (not “Not signed in”), `Inbox`/`Inbox (n)`, `Open SubKit`, `Quick note …`, `Pause for 1 hour`, `Settings…`, `Quit SubKit` |
| capture in Inbox within seconds | HTTP readback finds the unique note ≤ 10 s after ⌘↩, and the window shows it |
| chat from the item | the chat action opens a conversation; HTTP readback shows the item as reference |

Unit tests in `qa/desktop/nightly/test_nightly.py` drive `check_tray_capture` with synthetic captures and
readbacks (pass, missing entry, late capture, missing reference, unreached step → `not_run`).

## Chat action (owner answer, 2026-12-18)

The third criterion now reads “Review in chat” opens a conversation with the item as an @ reference”. The journey
presses the documented Inbox action **Review in chat** (English UI;
`collect-ideas-and-turn-them-into-knowledge-or-skills.en.md:85`), sends the seeded message and reads the new
conversation back over HTTP: a message must carry an `intake_item` reference to the captured item. No other
criterion changes.

## Wiring

- `qa/desktop/nightly/tray_capture.py`: the pure verdict `check_tray_capture`, the readback `read_back` and the
  imperative edge `collect` (person-owned reader key minted through the fixture operator key, removed afterwards).
- `Journey.readback`: `run.py` calls it once after the phases (also after a failed native assertion) and keeps the
  result in the receipt under `readback`. Without either operator key source the case is skipped with the same reason as
  the other HTTP readback journeys (`skip_reason`), never `failed`. The receipt names the key source, never a key.
- `{capture_text}`: a unique `QA-9 capture <hex>` per run, typed into the quick note.
- Receipt rows: `Context.record(name, transcript, steps)` keeps each driver run with the steps it ran ("phase 0",
  "phase 0 continued", "phase 1", "phase 1 reconnected"), and `driver_assertions(ctx.legs)` maps every asserting
  step to its own transcript. Before, rows were looked up by position in `ctx.transcripts`, so the continued
  transcript took phase 1's place and phase 1's passed steps showed as `not_run` (run 51761157137). The diagnosis
  stage and the accessibility dump name the same legs.

## Audit

`german-text.txt:604` lists `qa/journeys/catalog.json` with 2383 (the #1017 merge already lowered it from
2384). The generated language case has no row any more. Measured with `germanTextLines`: the catalog counts 2324
German lines before and after the criterion change, so this work lowers no row.

## Part plan

1. Part 1: catalog registration of the capture case in `desktop-nightly`, `journeys.py` case + pure verdict,
   HTTP readback helper, unit tests, regenerated specs, `bun test qa/runner` green.
2. Part 2 (only if part 1 does not fit): native evidence on the macOS shard; receipt with tag and commit.
