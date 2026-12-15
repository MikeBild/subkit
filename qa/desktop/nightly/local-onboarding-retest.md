# Local onboarding retest (#1446)

The released owner-name Next starts provisioning with `ai: null` (product
commit `51a4d2c56438a6fcff6bf81df622f7660e0432a1`). Ordinary onboarding has no
AI-provider skip action. All four entry points now wait for the enabled
accessible Done button. OCR text alone cannot complete this step.

## Local verification

- `python3 -m unittest discover -s qa/desktop/nightly -p local_onboarding_test.py`
  compiles the actual Swift press handler against an offline AX boundary and
  exercises the three reported journeys and the shared helper. Success waits
  for provisioning; unfinished/failed provisioning and text-only Done cannot
  complete. This replay is not evidence that the signed app ran.
- `python3 -m unittest discover -s qa/desktop/nightly -p local_connector_navigation_test.py`
  preserves both connector-navigation replays. The historical receipt's index
  remains checked against the receipt; current navigation is identified by its
  action because removing the obsolete step shifts subsequent indices.
- `bun test apps/desktop/src/connect/features/local-setup/local-setup-model.test.ts`
  retains the product tests for the completion and error guards.

## Signed macOS verification still required

This factory job runs Linux and cannot execute the signed macOS application.
No native retest or new signed receipt is claimed here.

Run the existing `journeys` workflow from the candidate factory branch with
`mode=run`, `target=v14.11.7`, `trigger=manual`, and these `only` IDs:

- `desktop-user-confirms-stdio-connector-in-local-workspace`
- `desktop-operator-tests-local-http-and-https-connectors`
- `desktop-local-workspace-runs-engine-and-database-without-server`

Keep the normal signed-bundle installer, driver and independent readbacks.
The target product is v14.11.7, commit
`0a6038586b514086103d2b863abb3314f2475206`. Record the candidate checkout's
`git rev-parse HEAD` as the driver revision, distinct from the product commit.
Archive the resolved subject, signature verification, harness manifest
(`qa_commit` and file digests), and each case receipt. Do not substitute
v14.11.8 or the workflow head for the signed product revision.

The original report names run 49312792648, job 151735011865 and workflow head
ab36302ca. Those identify the reported failure, not a new successful retest.
A passing retest requires all case-specific assertions: Engine responses and
workspace data on disk, connector HTTP/HTTPS readbacks, and command approval
plus process/handshake evidence. A navigation-only success is insufficient.

## Round 1 rework: Cockpit handoff

The signed retest at run `49341185658` used driver `27b7a3dc2` and passed
Done, but all three cases failed the subsequent Cockpit navigation. It is
not a passing onboarding retest. Product commit `66e7e17fd` moved Connectors
into Settings; the v14.11.7 tag includes that change in
`apps/cockpit/src/app/navigation.ts` and `features/settings/model/settings-nav.ts`.
The ordinary workspace and shared device helper now observe Settings as the
shell readiness signal. Both HTTP/HTTPS legs and the stdio wizard open
Settings before selecting Connectors. Stdio also reattaches after Done.
All provisioning gates, case criteria and independent readbacks remain intact.

`local_cockpit_handoff_test.py` executes all four registered handoffs against
the released navigation boundary and rejects an unready shell. The Swift
navigation regression executes the actual press handler for all three wizard
entries, including an unresponsive Settings control. The historical collapsed
navigation replay remains covered separately for the driver's reveal option.
These controlled replays do not replace the signed retest described above.

## Round 2 rework: explicit completion observations

The standalone workspace now opens Settings → Connectors and requires Add
connector on that page before its screenshot. Its Engine, database and profile
readbacks are unchanged. The stdio case opens Tools after Allow, opens the
Environment names tool and its Details disclosure, and requires the exact
server name `env_dump`. This follows the released connector Tools panel and
its technical-name field, rather than treating an incidental tool title as
completion. The successful inspect request, grant, process and handshake
checks remain mandatory. The final assertion now also requires the captured
server name and retains all post-approval inspect request statuses and the
captured tool text in its receipt, including on failure.

The previous signed receipt cannot distinguish a failed inspect response from
an unfinished request: its only final-assertion observation was the handshake.
No claim is made about that missing response. The new mandatory tool observation
keeps the app running until the Tools panel has received and displayed the
fixture's tool identity. Run all three signed cases again and retain the raw
`stdio-engine.jsonl`, phase transcript, screenshots, subject and harness manifest
alongside the consolidated receipts. The workflow currently archives only
consolidated receipts, so download the per-case runtime evidence before cleanup
when diagnosing a native failure. The added local boundary tests do not establish
that this revision passes on signed macOS.
