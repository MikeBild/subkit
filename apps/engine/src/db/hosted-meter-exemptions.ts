const ledger =
  "Quota and budget ledger: metering it would charge the meter itself, and it must stay writable to settle or release usage when the allowance is exhausted.";
const authFlow =
  "Sign-in and authorization flow state: must stay writable so a tenant at its limit can still sign in, authorize, revoke and clean up; values are size-bounded by hosted_operational_guard.";
const dedup =
  "Replay and deduplication marker without content: refusing it at the limit would turn quota exhaustion into duplicate processing.";
const erasure =
  "Erasure bookkeeping that must stay writable while a tenant is deleted, even when its allowance is exhausted.";

const taskState =
  "Task run and standing-permission state without content (ids, closed states, reason codes, counters, each bounded by a check constraint): must stay writable so a tenant at its limit can still end or stop a run and revoke a permission; the task content is metered in tasks and the run conversation in conversations and conversation_messages.";

const scheduleHistory =
  "Schedule history without content (ids, instants, closed states, reason codes and a bounded counter, each held by a check constraint): must stay writable so a tenant at its limit still sees why a due run was skipped or held; repeated skips merge into one row and old rows are pruned by retention.";

const personalPermissionState =
  "Per-person confirmation settings and standing approval rules without content (closed states, counters, a scope and choices each bounded by a check constraint): must stay writable so a person at the tenant limit can still switch back to asking and revoke a rule.";

const deviceState =
  "Device registry state without content (a device label, a public key, instants, a stop generation and the allowance list the person keeps on that device, each bounded by a check constraint): must stay writable so a tenant at its limit can still revoke a device, stop its local steps and remove an allowance.";

const deviceCommandState =
  "Device command channel state (a command id, a closed state, instants, a stop generation, and encrypted arguments and results bounded by check constraints): must stay writable so a tenant at its limit can still stop, cancel or close a local step; the step output it carries is metered in execution_steps.";

const deviceUploadStaging =
  "Staged chunks of a file a device imports, bounded per chunk and per upload by check constraints, admitted against the file-byte quota when the upload opens and removed when it is committed, aborted or expires after an hour; the committed file is metered in files.";

const attentionSnooze =
  "Per-person snooze of an attention entry without content (a key, an instant, bounded by the primary key): must stay writable so a person at the tenant limit can still silence or restore a reminder.";

const heldDeliveryStaging =
  "Signed inbound deliveries held while their workflow waits for a first approval, bounded per hook by a row cap, per row by a byte check constraint and in time by expiry; a replay admits each one as an execution, where its input is metered.";

const vaultUseState =
  "Per-use audit and approval rows of a vault sign-in or payment, not a storage line item: no vault values, only ids, an origin, a card's last four digits and closed purposes and states held by check constraints, one row per device command by a unique key; must stay writable so a tenant at its limit can still settle, decline or expire a use that is under way, so a use is never replayed. The vault item is metered in vault_items, and every payment waits for the card owner's own approval and expires after 15 minutes.";

const vaultTicketStaging =
  "Single-use ticket that carries the encrypted values of one vault use to the device, not a storage line item: one per use by a unique key, deleted when the device claims it or when it expires after 60 seconds; the vault item is metered in vault_items.";

const hostedTrialEntitlement =
  "Trial eligibility and bounded turn allowance ledger without user content (window instants and bounded counters): it must remain writable to reserve, settle or expire a trial turn; user content is metered in conversations and conversation_messages.";

const hostedTrialTurnReservation =
  "Per-turn cost ledger with an idempotency key and expiring reservation lease. Settlement and refunds must remain writable. Conversation messages account for user content.";

export const HOSTED_METER_EXEMPTIONS: Readonly<Record<string, string>> = {
  chat_sdk_state:
    "Channel transport state of the Chat SDK (dedupe markers, locks, modal context, thread subscriptions), bounded per row by a byte check constraint and pruned on expiry: must stay writable so a tenant at its limit still gets duplicate webhooks dropped and open cards answered; message content is metered in conversation_messages.",
  chat_card_messages:
    "Delivery bookkeeping that ties a chat card to the channel message that shows it (ids and a short ref, each bounded by a check constraint): must stay writable so a card answered at the limit still turns resolved in every channel; the card is metered in chat_cards.",
  skill_revision_bases:
    "One version pointer per draft. The draft and its supporting resources are metered as skill content.",
  external_mcp_skill_imports:
    "Connector import identity and package fingerprint for retry detection. Skill content and resources are metered separately.",
  external_mcp_event_seen:
    "Short-lived per-binding event-id deduplication marker without payload. Rows are pruned after 30 days, so retries cannot duplicate delivery without becoming tenant storage content.",
  attention_snoozes: attentionSnooze,
  caller_budget_units: ledger,
  external_call_metering: ledger,
  hosted_tenant_usage: ledger,
  hosted_work_admissions: ledger,
  hosted_trial_entitlements: hostedTrialEntitlement,
  hosted_trial_turn_reservations: hostedTrialTurnReservation,
  llm_usage: ledger,
  usage_events: ledger,
  connector_credential_setup_grants: authFlow,
  connector_oauth_start_grants: authFlow,
  connector_oauth_states: authFlow,
  desktop_login_codes: authFlow,
  mcp_oauth_access_tokens: authFlow,
  mcp_oauth_authorization_codes: authFlow,
  mcp_oauth_grants: authFlow,
  mcp_oauth_refresh_tokens: authFlow,
  mcp_oauth_states: authFlow,
  mcp_oauth_unknown_grants: authFlow,
  oidc_login_states: authFlow,
  sessions: authFlow,
  local_password_credentials:
    "Local sign-in credential state: must stay writable so a tenant at its limit can sign in, change a password, or remove local access; it stores only the one-way password verifier.",
  local_passkeys:
    "Local sign-in credential state: must stay writable so a tenant at its limit can sign in, add or revoke a passkey; it stores a public credential and bounded authenticator metadata.",
  local_passkey_challenges:
    "Short-lived local sign-in challenge state: must stay writable so a tenant at its limit can complete or cancel authentication; each challenge expires and is consumed once.",
  telegram_pairing_codes:
    "Short-lived channel-pairing state: must stay writable so a tenant at its limit can complete, cancel or expire a pairing; it stores only a one-way code hash and bounded identifiers.",
  device_runners: deviceState,
  device_allowances: deviceState,
  device_commands: deviceCommandState,
  device_uploads: deviceUploadStaging,
  device_upload_chunks: deviceUploadStaging,
  device_waits: deviceState,
  chat_events_seen: dedup,
  files_dedup_seen: dedup,
  webhook_replay_seen: dedup,
  webhook_held_deliveries: heldDeliveryStaging,
  device_runner_nonces: dedup,
  product_identity_tombstones: erasure,
  tenant_erasure_states: erasure,
  schedule_occurrences: scheduleHistory,
  task_grants: taskState,
  external_approval_policies:
    "One bounded administrator settings row per tenant. A tenant at quota must still be able to require approval or revoke an exception.",
  tool_approval_rules: personalPermissionState,
  user_setup_preferences: personalPermissionState,
  task_runs: taskState,
  chat_composer_attachments:
    "Per-person staging pointer without content (ids, a bounded slug and an expiry): the staged bytes are metered in files, and the row must stay writable so a person at the limit can still clear the tray.",
  conversation_turns:
    "Turn scheduling state without content (one active turn per conversation); the conversation content is metered in conversations and conversation_messages.",
  workflow_authority_pair_requests:
    "Pending pair approval of one workflow version: the proposed grant is bounded to 4 KB by a check constraint and becomes metered in workflow_execution_authorities once approved, and the row must stay writable so a tenant at its limit can still decline, withdraw or let a request expire.",
  transactional_mail_receipts:
    "Delivery outcome receipt without content: must stay writable to record whether an already sent mail was delivered, so a retry never sends it twice.",
  vault_payments: vaultUseState,
  vault_uses: vaultUseState,
  vault_secret_tickets: vaultTicketStaging,
  owned_resources:
    "Ownership ledger of ids a workflow created at a connector (an id bounded to 1024 characters by a check constraint and a closed state): must stay writable so a tenant at its limit still records what it created and settles a removal, so a removal is never sent twice.",
};
