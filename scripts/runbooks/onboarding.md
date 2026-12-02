# Onboarding release and verification

## User journeys

1. **Register or recover an account.** Newly issued verification and password-reset links return to SubKit. The sign-in flow establishes a fresh session. A first-time owner reaches workspace setup, a returning member reaches chat, and a valid signed invitation or client authorization resumes its original destination.
2. **Open a workspace.** Hosted users enter their profile and workspace details. Self-hosted operators create the first owner using their setup link or CLI. On a local Mac the user chooses a folder and name. Each path opens a usable workspace before provider setup.
3. **Try the product.** The ticket sample uses fictional data. Saving, approving and running the workflow use the current user's existing permissions. A new Cloud workspace with a funded allowance can also submit a real question and revisit the persisted reply.
4. **Continue after the trial.** An owner can connect a workspace provider in Settings. A member can ask an administrator for access. Existing client connections, saved Clipper drafts and the optional setup questionnaire remain accessible from their respective entry points.
5. **Publish and verify.** Run each local channel below. Tag the exact tested commit using the release procedure and verify the deployed version, signed Desktop artifacts and published client flows. For a deferred mutation run, produce the mutation evidence on the tagged commit after publication.

## Cloud pilot

The operator workspace funds the pilot without a deployment. In that workspace, open Settings → AI, add an AI access with its key and assign it under “AI roles” → “Cloud trial” with exactly one model. The pilot runs only while that model has a known price of at most EUR 2 per million input tokens and EUR 10 per million output tokens; add a missing price under “Model prices” in the AI settings. The role shows whether the pilot is on and, if not, why. Each answer is limited to 180,000 input and 2,048 output tokens, and reservations use those fixed ceilings. The workspace shares three answered messages across seven days. The operator ceilings are EUR 10 per UTC day and EUR 100 over the pilot. Removing the assignment turns the pilot off. Without an operator workspace (`engine --set-operator-tenant <slug>`) the pilot stays off.

## Measurement boundaries

| Transition | Counter | Counts | Does not count |
| --- | --- | --- | --- |
| registration journey started | `subkit_hosted_registration_started_total` | a verified identity that reaches the hosted welcome form | people, provider completions, admission, self-hosted tenants |
| registration completed | `subkit_hosted_registrations_total` | one newly admitted self-service workspace | replays, existing workspaces, self-hosted tenants |
| workspace activated | `subkit_hosted_workspace_first_assistant_results_total{surface="…"}` | the earliest durable, non-empty assistant text result across all conversations in one self-service workspace | attempts, user messages, empty/tool-only assistant rows, later conversations, retries and self-hosted tenants |

The two registration counters have no labels. Activation has only an allowlisted
engine surface (`web`, CLI/desktop client surfaces, MCP, chat, API, or `other`),
never an identity, tenant, URL, message, provider or client identifier.

```text
registration completion = increase(subkit_hosted_registrations_total[7d])
                        / increase(subkit_hosted_registration_started_total[7d])

workspace activation = sum(increase(subkit_hosted_workspace_first_assistant_results_total[7d]))
                     / increase(subkit_hosted_registrations_total[7d])
```

These are not unique-person, answer-success, retained-user or attempted-message
rates. Activation is a detached best-effort claim after the message write; it
cannot block registration/chat. It atomically sets the trial entitlement's
`first_result_at` once; retries and later results update no row. A process
failure after persistence may undercount. There is no production baseline for
this release: record the release timestamp, then establish the first comparable
window after deployment.

The hosted account provider is configured to issue new verification and
password-reset returns with `continue=account`. With exactly one configured
OIDC provider, that marker starts the server-owned sign-in flow and returns a
fresh session to `/cockpit/chat/new`. Existing/older links without the marker
retain the provider's prior return behaviour; signed desktop and deep-link
journeys always retain their signed destination.

## Local harness: readiness evidence

Run database suites one at a time against the isolated database; concurrent
migrations invalidate the evidence.

```sh
export DATABASE_URL=postgres://subkit:subkit-test@127.0.0.1:15432/subkit
bun run verify:onboarding cloud api mcp pwa desktop cli clipper selfhost hostinger slack google telegram

# Focused regression checks for the changed return/activation contracts.
DATABASE_URL=postgres://subkit:subkit-test@127.0.0.1:15432/subkit bun test apps/engine/src/http/routes/identity/onboarding.test.ts
DATABASE_URL=postgres://subkit:subkit-test@127.0.0.1:15432/subkit bun test apps/engine/src/http/routes/identity/login.test.ts
DATABASE_URL=postgres://subkit:subkit-test@127.0.0.1:15432/subkit bun test apps/engine/src/http/routes/identity/desktop-login.test.ts apps/engine/src/http/routes/identity/desktop-login.tenant.test.ts
DATABASE_URL=postgres://subkit:subkit-test@127.0.0.1:15432/subkit bun test apps/engine/src/http/routes/identity/memberships.test.ts
DATABASE_URL=postgres://subkit:subkit-test@127.0.0.1:15432/subkit bun test apps/engine/src/observability/hosted-activation.test.ts
bun test apps/clipper/src/clipper.test.ts apps/clipper/src/options.test.ts
bun test apps/cockpit/src/features/pwa/deep-link.test.ts
```

This is readiness evidence, not evidence that a third-party provider, mailbox,
signed desktop artifact or published extension works. Inspect fixture-only DE
and EN welcome screenshots at desktop and mobile widths: name, workspace and
time zone only; no provider or key block.

## Published-channel verification

Every row needs an authorized fixture and redacted evidence. Mark it
**ready** if its local harness passed but the prerequisite is unavailable;
mark it **verified** only after the acceptance action completed.

| Channel | Required prerequisite | Verified acceptance |
| --- | --- | --- |
| Cloud browser | authorized test identity and mailbox | sign in or register, finish welcome, reach `/cockpit/chat/new`, receive one harmless fixture result |
| Password recovery | disposable authorized mailbox and actual provider recovery path | request/reset through the provider, then verify the final continuation; never retain a link or code |
| PWA | signed-in fixture browser over HTTPS | install/open, deep-link to chat and resume installation scope |
| Desktop | signed, published desktop artifact and fixture account | complete browser sign-in back into the standalone desktop app; confirm the intended Cockpit route |
| CLI | isolated profile and fixture account | browser OAuth exchange succeeds once and replay is refused |
| Web Clipper | fixture browser profile and unfinished local draft | OAuth from settings returns and reopens that precise draft; capture once and retry safely |
| HTTP API | scoped workspace credentials | authenticate, read the current workspace, perform a permitted action, and confirm isolation when access is revoked |
| MCP | fixture OAuth client and workspace | complete the authorization flow, initialize the connection, list the scoped tools, and call a permitted read tool |
| Slack | linked sandbox Slack workspace | link the intended user, send a fixture message and redeliver the same event; verify one turn |
| Google Chat | authorized test space and app | pair the space, send a fixture message, and verify one turn after a duplicate event |
| Telegram | linked test bot and chat | pair the chat, send a fixture message, and verify the reply and duplicate handling |
| Self-hosted Docker | clean operator deployment with persistent storage | complete browser setup without an AI key, run the sample, restart, and reopen the same workspace |
| Hostinger | disposable VPS with the published hosting overlay | deploy the release manifest, open the setup link, complete the keyless first run and verify the public health version |

Record release version, date, actor role, fixture type, resulting path and
redacted evidence. Do not put event IDs, mail links, tokens or customer data in
this file.

## After the tag

For the exact tag, wait for `release` and `docs`, then use the shipped health
contract:

```sh
gh run list --workflow release.yml --limit 10
gh run view <run-id> --json jobs
bun run release verify --engine-url <url> --version <version>
curl --fail --silent --show-error <url>/health
```

If health/version, generic sign-in, or a required fixture channel fails, stop
broad rollout. Registry recovery uses the verified digest in `release.yml`.
Hosted deployment and identity-provider rollback stay operator-controlled; use
the control-plane procedure and repeat only the affected row.
