import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  AI_PROVIDER_PRESETS,
  AiConnectionBaseUrl,
  BOOTSTRAP_AI_PROVIDERS,
  BOOTSTRAP_CONNECTION_PROTOCOLS,
} from "@shared/llm-providers.ts";
import { parseSecretReference } from "@shared/vault-handle.ts";
import { and, eq, sql } from "drizzle-orm";
import pc from "picocolors";
import { z } from "zod";
import { auditAwait } from "../audit/audit.ts";
import { AuditAction, SYSTEM_TENANT_ID } from "../audit/types.ts";
import { getConfig, isConfigLoaded } from "../config/index.ts";
import type { Db, Executor, Transaction } from "../db/client.ts";
import { llmConnections, withTenantScope } from "../db/index.ts";
import { engineSettings, tenants } from "../db/schema/identity.ts";
import {
  issueBootstrapAdminKey,
  seedTenantBootstrap,
  type TenantBootstrapPayload,
} from "../db/seed.ts";
import { readEnv } from "../env.ts";
import {
  AiConnectionKeyRejected,
  AiConnectionModelSelectionRequired,
  AiConnectionProbeFailed,
  bindAiConnectionToWorkspaceCredential,
  createAiConnection,
  createVerifiedAiConnection,
  replaceAiRoleRoute,
} from "../llm/index.ts";
import { type LlmAccessProbe, probeLlmAccess } from "../llm/runtime/access-probe.ts";
import { logger } from "../logging/index.ts";
import type { SeededRoleIds } from "../rbac/seed.ts";
import { getDeep, settingSecretName } from "../runtime-config/index.ts";
import { stageLlmAccess, untilLlmAccessApplied } from "../runtime-config/llm-access.ts";
import {
  activateRuntimeRevision,
  getRuntimeConfigState,
  getRuntimeRevision,
  prepareRuntimeConfig,
} from "../runtime-config/service.ts";
import { lockRuntimeConfigState } from "../runtime-config/state-columns.ts";
import { now } from "../utils/clock.ts";

export const BOOTSTRAP_COMPLETED_KEY = "bootstrap.completed";
const BOOTSTRAP_ACTIVATION_KEY = "bootstrap.pending_activation";

interface PendingBootstrap {
  tenant_id: string;
  user_id: string;
  system_account_id: string;
  tenant_name: string;
  admin_email: string;
  revision: number;
  initialized_instance_default: boolean;
}

export const BOOTSTRAP_TOKEN_KEY = "bootstrap.token";

export const BOOTSTRAP_TOKEN_TTL_MS = 15 * 60 * 1000;

export const BOOTSTRAP_MAX_ATTEMPTS = 5;
const BOOTSTRAP_WINDOW_MS = 15 * 60 * 1000;

export const BOOTSTRAP_LLM_PROVIDERS = [
  ...BOOTSTRAP_AI_PROVIDERS,
  ...BOOTSTRAP_CONNECTION_PROTOCOLS,
] as const;

export const BootstrapSetupPayloadSchema = z.object({
  admin_email: z.string().email().min(3).max(254),
  tenant_name: z.string().min(1).max(120),
  llm_provider: z.enum(BOOTSTRAP_LLM_PROVIDERS).optional(),
  llm_api_key: z.string().max(4096).optional(),
  llm_base_url: AiConnectionBaseUrl.optional(),
  llm_preset_id: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .optional()
    .describe("Optional provider catalog entry selected during first-run setup"),
  llm_model: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe(
      "Model id (Azure: deployment name) the key is checked with and saved as llm.model; without it the provider's configured or default model is used",
    ),
});

type BootstrapSetupPayload = z.infer<typeof BootstrapSetupPayloadSchema>;

interface TokenEnvelope {
  token_sha256: string;
  expires_at_ms: number;
}

interface RateLimitEntry {
  count: number;
  window_started_at: number;
}

const ipAttempts = new Map<string, RateLimitEntry>();

export function _resetRateLimitForTests(): void {
  ipAttempts.clear();
}

function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function constantTimeEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

async function readSetting<T>(db: Executor, key: string): Promise<T | undefined> {
  const rows = await db
    .select({ value: engineSettings.value })
    .from(engineSettings)
    .where(eq(engineSettings.key, key))
    .limit(1);
  return rows[0]?.value as T | undefined;
}

async function writeSetting(db: Db, key: string, value: unknown): Promise<void> {
  await db
    .insert(engineSettings)
    .values({ key, value, updated_by: null })
    .onConflictDoUpdate({
      target: engineSettings.key,
      set: { value, updated_by: null, updated_at: new Date(now()) },
    });
}

async function deleteSetting(db: Db, key: string): Promise<void> {
  await db.delete(engineSettings).where(eq(engineSettings.key, key));
}

export async function isBootstrapPending(db: Executor): Promise<boolean> {
  if ((await readSetting<boolean>(db, BOOTSTRAP_COMPLETED_KEY)) === true) return false;
  const rows = await db
    .select({
      id: tenants.id,
      operator: tenants.is_operator,
      origin: tenants.origin,
      status: tenants.status,
    })
    .from(tenants)
    .limit(2);
  if (!rows.length) return true;
  const [first] = rows;
  if (
    rows.length !== 1 ||
    !first?.operator ||
    first.origin !== "self_hosted" ||
    first.status !== "active"
  )
    return false;
  const pending = await readSetting<PendingBootstrap>(db, BOOTSTRAP_ACTIVATION_KEY);
  return pending?.tenant_id === first.id;
}

export function readBootstrapStatus(db: Db) {
  return db.transaction(
    async (tx) => {
      const pending = await isBootstrapPending(tx);
      const envelope = pending
        ? await readSetting<TokenEnvelope>(tx, BOOTSTRAP_TOKEN_KEY)
        : undefined;
      return { pending, token_expired: envelope !== undefined && envelope.expires_at_ms <= now() };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

async function mintToken(db: Db): Promise<{ plaintext: string; expires_at: Date }> {
  const plaintext = readEnv("SUBKIT_BOOTSTRAP_KEY") ?? randomBytes(32).toString("hex");
  if (plaintext.length < 64 || plaintext.length > 128) {
    throw new Error("SUBKIT_BOOTSTRAP_KEY must contain 64..128 characters");
  }
  const envelope: TokenEnvelope = {
    token_sha256: sha256Hex(plaintext),
    expires_at_ms: now() + BOOTSTRAP_TOKEN_TTL_MS,
  };
  await writeSetting(db, BOOTSTRAP_TOKEN_KEY, envelope);
  return { plaintext, expires_at: new Date(envelope.expires_at_ms) };
}

export function buildBootstrapBanner(plaintextToken: string, expiresAt: Date): string {
  const banner = pc.bgYellow(pc.black(" SUBKIT FIRST-RUN BOOTSTRAP "));
  const server = isConfigLoaded() ? getConfig().server : undefined;
  const port = Number(readEnv("SUBKIT_HOST_PORT")) || server?.port || 3000;
  const address = new URL(server?.public_base_url || `http://localhost:${port}`);
  address.pathname = `${address.pathname.replace(/\/+$/, "")}/setup`;
  address.search = new URLSearchParams({ token: plaintextToken }).toString();
  address.hash = "";
  const headline = pc.bold(`Open ${address.href}`);
  const cmd = pc.cyan(`subkit init --token ${plaintextToken}`);
  const docker = pc.dim(
    [
      "In a container, run it there and pass the first admin and model:",
      `  docker exec <container> subkit init --token ${plaintextToken} \\`,
      '      --admin-email you@example.com --tenant-name "My Org" \\',
      "      --llm-provider anthropic --llm-api-key <key>",
      "More admin keys later: docker exec <container> engine --issue-admin-key --tenant <slug>",
    ].join("\n"),
  );
  const ttl = pc.dim(`Token expires at ${expiresAt.toISOString()} (15 minutes).`);
  const note = pc.dim("This link is for the first administrator. Keep it private.");
  return `\n${banner}\n${headline}\n\n  ${cmd}\n\n${docker}\n\n${ttl}\n${note}\n\n`;
}

interface BootstrapRunResult {
  status: "minted" | "already_completed";
  plaintext_token?: string;
  expires_at?: Date;
}

interface BootstrapRunDeps {
  stdout?: { write: (chunk: string) => unknown };
}

export async function run(db: Db, deps: BootstrapRunDeps = {}): Promise<BootstrapRunResult> {
  if (!(await isBootstrapPending(db))) {
    logger.info({
      module: "onboarding.bootstrap",
      action: "bootstrap.skipped",
      msg: "bootstrap not pending — sentinel set or tenants present",
    });
    return { status: "already_completed" };
  }

  const { plaintext, expires_at } = await mintToken(db);
  const out = deps.stdout ?? process.stdout;
  out.write(buildBootstrapBanner(plaintext, expires_at));

  logger.warn({
    module: "onboarding.bootstrap",
    action: "bootstrap.token_minted",
    msg: "first-run bootstrap token minted; awaiting POST /v1/setup",
    expires_at: expires_at.toISOString(),
    ttl_ms: BOOTSTRAP_TOKEN_TTL_MS,
  });

  return { status: "minted", plaintext_token: plaintext, expires_at };
}

type ConsumeFailureCode =
  | "rate_limited"
  | "gone"
  | "invalid_token"
  | "token_expired"
  | "validation_failed"
  | "llm_unreachable"
  | "key_rejected"
  | "model_selection_required"
  | "in_progress";

const BOOTSTRAP_LOCK = "subkit:bootstrap";

type ConsumeOutcome<T> =
  | ({
      status: "ok";
      tenant_id: string;
      user_id: string;
    } & T)
  | {
      status: "failed";
      code: ConsumeFailureCode;
      message: string;
      hint?: string;
      details?: Record<string, unknown>;
    };

interface ConsumeOptions {
  ip?: string;
  user_agent?: string | null;
  stdout?: { write: (chunk: string) => unknown };
  probe?: LlmAccessProbe;
}

export const LLM_UNREACHABLE_HINT =
  "nothing was saved — no tenant, no key; fix the key or the provider and run `subkit init` again with the same token";

export async function consume(
  db: Db,
  rbacIds: SeededRoleIds,
  rawPayload: unknown,
  opts: ConsumeOptions & { token: string },
) {
  return consumeWithCredentials(db, rbacIds, rawPayload, opts, async (tx, result) => {
    const key = await issueBootstrapAdminKey(tx, result.tenant_id, result.system_account_id);
    if (!key) throw new Error("bootstrap admin key already issued");
    return { api_key_plaintext: key.plaintext, api_key_prefix: key.prefix };
  });
}

type FirstOwner = Pick<PendingBootstrap, "tenant_id" | "user_id" | "system_account_id">;
type IssueCredentials<T> = (tx: Transaction, result: FirstOwner) => Promise<T>;

export async function consumeWithCredentials<T>(
  db: Db,
  rbacIds: SeededRoleIds,
  rawPayload: unknown,
  opts: ConsumeOptions & { token: string },
  issueCredentials: IssueCredentials<T>,
): Promise<ConsumeOutcome<T>> {
  const ip = opts.ip ?? "unknown";
  if (!checkRateLimit(ip)) {
    await emitFailure(db, "rate_limited", "rate limit exceeded for this IP", opts);
    return {
      status: "failed",
      code: "rate_limited",
      message: "too many bootstrap attempts from this IP — wait 15 minutes",
    };
  }
  return await db.transaction(async (tx) => {
    const claim = (await tx.execute(
      sql`select pg_try_advisory_xact_lock(hashtextextended(${BOOTSTRAP_LOCK}, 0)) as claimed`,
    )) as unknown as { rows: Array<{ claimed: boolean }> };
    if (claim.rows[0]?.claimed !== true) {
      await emitFailure(db, "in_progress", "another first start holds the bootstrap", opts);
      return {
        status: "failed",
        code: "in_progress",
        message: "another first start is running right now",
        hint: "wait until it finishes; if it fails, run `subkit init` again with the same token",
      } as const;
    }
    return consumeClaimed(db, rbacIds, rawPayload, opts, issueCredentials);
  });
}

async function consumeClaimed<T>(
  db: Db,
  rbacIds: SeededRoleIds,
  rawPayload: unknown,
  opts: ConsumeOptions & { token: string },
  issueCredentials: IssueCredentials<T>,
): Promise<ConsumeOutcome<T>> {
  if (!(await isBootstrapPending(db))) {
    await emitFailure(db, "gone", "bootstrap already completed", opts);
    return {
      status: "failed",
      code: "gone",
      message: "bootstrap already completed",
    };
  }

  const envelope = await readSetting<TokenEnvelope>(db, BOOTSTRAP_TOKEN_KEY);
  if (!envelope) {
    await emitFailure(db, "invalid_token", "no bootstrap token on file", opts);
    return {
      status: "failed",
      code: "invalid_token",
      message: "no active bootstrap token",
    };
  }
  if (!constantTimeEquals(sha256Hex(opts.token), envelope.token_sha256)) {
    await emitFailure(db, "invalid_token", "token mismatch", opts);
    return {
      status: "failed",
      code: "invalid_token",
      message: "invalid bootstrap token",
    };
  }

  if (envelope.expires_at_ms <= now()) {
    const reminted = await mintToken(db);
    (opts.stdout ?? process.stdout).write(
      buildBootstrapBanner(reminted.plaintext, reminted.expires_at),
    );
    logger.warn({
      module: "onboarding.bootstrap",
      action: "bootstrap.token_reminted",
      msg: "expired bootstrap token redeemed; fresh token minted and banner reprinted",
      expires_at: reminted.expires_at.toISOString(),
    });
    await emitFailure(db, "token_expired", "bootstrap token expired — fresh token minted", opts);
    return {
      status: "failed",
      code: "token_expired",
      message: "bootstrap token expired",
      hint: "a fresh token was just printed to the engine logs — copy the new `subkit init --token <token>` command from there and re-run it",
    };
  }

  const parsed = BootstrapSetupPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    await emitFailure(db, "validation_failed", "payload failed schema validation", opts, {
      issues: parsed.error.issues.map((i) => ({
        path: i.path,
        message: i.message,
      })),
    });
    return {
      status: "failed",
      code: "validation_failed",
      message: "setup payload failed validation",
    };
  }
  const payload = parsed.data;
  const hasProvider = payload.llm_provider !== undefined;
  const hasKey = payload.llm_api_key !== undefined;
  if (
    hasProvider !== hasKey ||
    (!hasProvider && (payload.llm_base_url || payload.llm_preset_id || payload.llm_model))
  ) {
    return {
      status: "failed",
      code: "validation_failed",
      message: hasProvider ? "Supply the API key." : "Choose the AI provider.",
    };
  }
  const pending = await readSetting<PendingBootstrap>(db, BOOTSTRAP_ACTIVATION_KEY);
  if (payload.llm_provider === undefined) {
    if (pending) {
      return {
        status: "failed",
        code: "validation_failed",
        message: "Finish the pending provider setup with its original connection.",
      };
    }
    return db.transaction(async (tx) => {
      const result = await seedTenantBootstrap(tx, rbacIds, {
        admin_email: payload.admin_email,
        tenant_name: payload.tenant_name,
        tenant_slug: deriveTenantSlug(payload.tenant_name),
        create_metrics_key: false,
        defer_admin_key: true,
      });
      return finishBootstrap(tx, result, payload, opts, issueCredentials);
    });
  }
  const preset = payload.llm_preset_id
    ? AI_PROVIDER_PRESETS.find((candidate) => candidate.id === payload.llm_preset_id)
    : undefined;
  if (payload.llm_preset_id && (!preset || preset.kind !== payload.llm_provider))
    return {
      status: "failed",
      code: "validation_failed",
      message: "The selected provider does not match the connection protocol.",
    };

  if (
    pending &&
    (pending.admin_email !== payload.admin_email || pending.tenant_name !== payload.tenant_name)
  ) {
    return {
      status: "failed",
      code: "validation_failed",
      message: "resume setup with the workspace and admin email used for this token",
    };
  }

  const protocol = BOOTSTRAP_CONNECTION_PROTOCOLS.find((kind) => kind === payload.llm_provider);
  if (protocol) {
    const model = payload.llm_model;
    const baseUrl = payload.llm_base_url;
    if (!baseUrl)
      return {
        status: "failed",
        code: "validation_failed",
        message: "Supply the server base URL.",
      };
    if (pending)
      return {
        status: "failed",
        code: "validation_failed",
        message: "Finish the pending provider setup with its original connection.",
      };
    try {
      return await db.transaction(async (tx) => {
        const result = await seedTenantBootstrap(tx, rbacIds, {
          admin_email: payload.admin_email,
          tenant_name: payload.tenant_name,
          tenant_slug: deriveTenantSlug(payload.tenant_name),
          create_metrics_key: false,
          defer_admin_key: true,
        });
        const actor = {
          tenant_id: result.tenant_id,
          actor_id: result.user_id,
          actor_type: "user" as const,
        };
        const saved = await createVerifiedAiConnection(
          tx,
          actor,
          {
            name: preset?.label ?? new URL(baseUrl).host,
            kind: protocol,
            base_url: baseUrl,
            api_key: payload.llm_api_key!,
          },
          model,
        );
        if (!saved) throw new Error("Could not create the initial AI connection");
        const selectedModel = saved.last_test_result?.model;
        if (!selectedModel) throw new Error("The initial AI connection has no verified model");
        for (const role of saved.last_test_result?.suggested_roles ?? []) {
          if (
            (await replaceAiRoleRoute(tx, actor, role, [
              { connection_id: saved.id, model: selectedModel },
            ])) !== "saved"
          )
            throw new Error("Could not assign the first-run model");
        }
        return finishBootstrap(tx, result, payload, opts, issueCredentials);
      });
    } catch (error) {
      if (error instanceof AiConnectionKeyRejected) {
        await emitFailure(db, "key_rejected", "gateway key rejected", opts);
        return { status: "failed", code: "key_rejected", message: error.message };
      }
      if (error instanceof AiConnectionModelSelectionRequired) {
        await emitFailure(
          db,
          "model_selection_required",
          "gateway model selection required",
          opts,
          {
            models: error.models,
            manual_model: error.manualModel,
          },
        );
        return {
          status: "failed",
          code: "model_selection_required",
          message: error.manualModel
            ? "Enter the model ID used by this server."
            : "Choose a model before continuing.",
          details: { models: error.models, manual_model: error.manualModel },
        };
      }
      if (!(error instanceof AiConnectionProbeFailed)) throw error;
      await emitFailure(db, "llm_unreachable", "gateway probe failed", opts, {
        llm_provider: protocol,
      });
      return {
        status: "failed",
        code: "llm_unreachable",
        message: error.message,
        hint: LLM_UNREACHABLE_HINT,
      };
    }
  }
  const provider = BOOTSTRAP_AI_PROVIDERS.find((kind) => kind === payload.llm_provider);
  if (!provider || payload.llm_base_url || !payload.llm_api_key)
    return {
      status: "failed",
      code: "validation_failed",
      message:
        "Select a compatible protocol when supplying a server URL. Direct providers require an API key.",
    };
  const access = await (opts.probe ?? probeLlmAccess)({
    provider,
    api_key: payload.llm_api_key,
    ...(payload.llm_model ? { model: payload.llm_model } : {}),
  });
  if (!access.ok) {
    await emitFailure(db, "llm_unreachable", access.reason, opts, {
      llm_provider: payload.llm_provider,
      model: access.model,
    });
    return {
      status: "failed",
      code: "llm_unreachable",
      message: `the LLM access check failed: ${access.reason}`,
      hint: pending
        ? "the setup is pending; check the provider and retry with the same token"
        : LLM_UNREACHABLE_HINT,
    };
  }

  const model = access.model ?? payload.llm_model;
  const change = {
    provider,
    api_key: payload.llm_api_key,
    ...(model ? { model } : {}),
  };
  let reservation = pending;
  try {
    let needsRevision = true;
    if (reservation) {
      const state = await getRuntimeConfigState(db);
      const revision =
        state.saved_revision === reservation.revision
          ? reservation.revision
          : state.active_revision;
      const config = await prepareRuntimeConfig(db, await getRuntimeRevision(db, revision));
      const bound = config.tenants[reservation.tenant_id]?.llm;
      needsRevision = !(
        bound?.provider === change.provider &&
        bound.api_key === change.api_key &&
        (change.model === undefined || bound.model === change.model)
      );
      if (revision !== state.active_revision) {
        const activated = await activateRuntimeRevision(db, revision, {
          tenant_id: reservation.tenant_id,
          actor_type: "user",
          actor_id: reservation.user_id,
          source: "bootstrap",
        });
        if (activated.activation_status !== "active")
          throw new Error("pending setup revision did not activate");
      }
    }
    if (needsRevision) {
      const staged = await db.transaction(async (tx) => {
        const state = await lockRuntimeConfigState(tx);
        if (state.saved_revision !== state.active_revision)
          throw new Error("another runtime change is pending");
        const result =
          pending ??
          (await seedTenantBootstrap(tx, rbacIds, {
            admin_email: payload.admin_email,
            tenant_name: payload.tenant_name,
            tenant_slug: deriveTenantSlug(payload.tenant_name),
            create_metrics_key: false,
            defer_admin_key: true,
          }));
        const staged = await stageLlmAccess(tx, {
          tenant_id: result.tenant_id,
          change,
          actor: { tenant_id: result.tenant_id, actor_type: "user", actor_id: result.user_id },
          source: "bootstrap",
          initializeInstanceDefault: true,
          ...(pending?.initialized_instance_default
            ? { replaceInstanceDefaultAt: pending.revision }
            : {}),
        });
        const reservation: PendingBootstrap = {
          tenant_id: result.tenant_id,
          user_id: result.user_id,
          system_account_id: result.system_account_id,
          revision: staged.revision,
          initialized_instance_default: staged.initializedInstanceDefault,
          tenant_name: payload.tenant_name,
          admin_email: payload.admin_email,
        };
        await writeSetting(tx, BOOTSTRAP_ACTIVATION_KEY, reservation);
        return { reservation, activate: staged.activate };
      });
      reservation = staged.reservation;
      await staged.activate(db);
    } else if (reservation) {
      await untilLlmAccessApplied(reservation.tenant_id, change);
    }
    if (!reservation) throw new Error("missing first-run setup state");
  } catch (err) {
    logger.warn({
      module: "onboarding.bootstrap",
      action: "setup.config_persist_failed",
      msg: "runtime configuration revision failed; tenant bootstrap remains incomplete",
      error: err instanceof Error ? err.message : String(err),
    });
    await emitFailure(db, "validation_failed", "runtime configuration activation failed", opts);
    return {
      status: "failed",
      code: "validation_failed",
      message: "runtime configuration activation failed",
    };
  }

  if (provider === "anthropic" || provider === "openai" || provider === "gemini") {
    try {
      await ensureDirectBootstrapRoleConnection(db, reservation, provider, model);
    } catch (err) {
      logger.warn({
        module: "onboarding.bootstrap",
        action: "setup.connection_persist_failed",
        msg: "the direct-provider connection could not be saved for role routing",
        error: err instanceof Error ? err.message : String(err),
      });
      return {
        status: "failed",
        code: "validation_failed",
        message: "the provider was configured but its workspace connection could not be saved",
      };
    }
  }

  return finishBootstrap(db, reservation, payload, opts, issueCredentials);
}

async function ensureDirectBootstrapRoleConnection(
  db: Db,
  owner: PendingBootstrap,
  provider: "anthropic" | "openai" | "gemini",
  model: string | undefined,
): Promise<void> {
  if (!model) return;
  const { document } = await getRuntimeRevision(
    db,
    (await getRuntimeConfigState(db)).active_revision,
  );
  const candidateReference = getDeep(document, ["tenants", owner.tenant_id, "llm", "api_key"]);
  const reference = typeof candidateReference === "string" ? candidateReference : null;
  const credential = reference ? parseSecretReference(reference) : null;
  const expectedName = settingSecretName(owner.tenant_id, ["llm", "api_key"]);
  if (!reference || !credential || credential.name !== expectedName)
    throw new Error("workspace AI credential was not activated");
  const preset = AI_PROVIDER_PRESETS.find((candidate) => candidate.id === provider);
  if (!preset) throw new Error(`missing catalog entry for ${provider}`);
  const actor = {
    tenant_id: owner.tenant_id,
    actor_id: owner.user_id,
    actor_type: "user" as const,
  };
  await withTenantScope(db, owner.tenant_id, (scoped) =>
    scoped.transaction(async (tx) => {
      let [connection] = await tx
        .select({ id: llmConnections.id })
        .from(llmConnections)
        .where(
          and(
            eq(llmConnections.tenant_id, owner.tenant_id),
            eq(llmConnections.secret_name, expectedName),
          ),
        )
        .limit(1);
      if (!connection) {
        const created = await createAiConnection(tx, actor, { name: preset.label, kind: provider });
        if (!created) throw new Error("a connection already uses the direct-provider name");
        const bound = await bindAiConnectionToWorkspaceCredential(tx, actor, created.id, reference);
        if (!bound) throw new Error("could not bind the workspace credential");
        connection = { id: bound.id };
      }
      for (const role of ["chat", "summarize"] as const) {
        const saved = await replaceAiRoleRoute(tx, actor, role, [
          { connection_id: connection.id, model },
        ]);
        if (saved !== "saved") throw new Error(`could not assign ${role}`);
      }
    }),
  );
}

async function finishBootstrap<T>(
  db: Db,
  result: FirstOwner,
  payload: BootstrapSetupPayload,
  opts: ConsumeOptions,
  issueCredentials: IssueCredentials<T>,
): Promise<ConsumeOutcome<T>> {
  const credentials = await db.transaction(async (tx) => {
    const issued = await issueCredentials(tx, result);
    await writeSetting(tx, BOOTSTRAP_COMPLETED_KEY, true);
    await deleteSetting(tx, BOOTSTRAP_TOKEN_KEY);
    await deleteSetting(tx, BOOTSTRAP_ACTIVATION_KEY);
    await auditAwait(
      {
        tenant_id: SYSTEM_TENANT_ID,
        actor_type: "system",
        actor_id: null,
        action: AuditAction.SETUP_COMPLETED,
        resource_type: "bootstrap",
        resource_id: result.tenant_id,
        result: "success",
        ip: opts.ip ?? null,
        user_agent: opts.user_agent ?? null,
        metadata: {
          tenant_id: result.tenant_id,
          admin_email: payload.admin_email,
          ...(payload.llm_provider ? { llm_provider: payload.llm_provider } : {}),
        },
      },
      tx,
    );
    return issued;
  });
  try {
    const { seedOnboardingDemo } = await import("./demo-seed.ts");
    const seeded = await seedOnboardingDemo(
      { tenant_id: result.tenant_id, actor_id: result.user_id, actor_type: "user" },
      db,
    );
    logger.info({
      module: "onboarding.bootstrap",
      action: "setup.demo_seeded",
      msg: "seeded starter workflows for the new tenant",
      tenant_id: result.tenant_id,
      created: seeded.created,
      skipped: seeded.skipped,
    });
  } catch (err) {
    logger.warn({
      module: "onboarding.bootstrap",
      action: "setup.demo_seed_failed",
      msg: "starter workflows could not be seeded; the tenant is usable but starts empty",
      tenant_id: result.tenant_id,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  logger.info({
    module: "onboarding.bootstrap",
    action: "bootstrap.completed",
    msg: "first-run bootstrap completed",
    tenant_id: result.tenant_id,
    user_id: result.user_id,
  });

  return {
    status: "ok",
    tenant_id: result.tenant_id,
    user_id: result.user_id,
    ...credentials,
  };
}

function checkRateLimit(ip: string): boolean {
  const checkedAt = now();
  const entry = ipAttempts.get(ip);
  if (!entry || checkedAt - entry.window_started_at > BOOTSTRAP_WINDOW_MS) {
    ipAttempts.set(ip, { count: 1, window_started_at: checkedAt });
    return true;
  }
  if (entry.count >= BOOTSTRAP_MAX_ATTEMPTS) return false;
  entry.count += 1;
  return true;
}

async function emitFailure(
  db: Db,
  code: ConsumeFailureCode,
  reason: string,
  opts: ConsumeOptions,
  extra?: Record<string, unknown>,
): Promise<void> {
  try {
    await auditAwait(
      {
        tenant_id: SYSTEM_TENANT_ID,
        actor_type: "system",
        actor_id: null,
        action: AuditAction.SETUP_FAILED,
        resource_type: "bootstrap",
        resource_id: null,
        result: "denied",
        reason,
        ip: opts.ip ?? null,
        user_agent: opts.user_agent ?? null,
        metadata: { code, ...extra },
      },
      db,
    );
  } catch (err) {
    logger.warn({
      module: "onboarding.bootstrap",
      action: "bootstrap.audit_failed",
      msg: "failed to write SETUP_FAILED audit row",
      code,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export function deriveTenantSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug.length > 0 ? slug : "subkit";
}

export const _internal = {
  readSetting,
  writeSetting,
  deleteSetting,
  mintToken,
  sha256Hex,
};

export type { LlmAccessProbe, TenantBootstrapPayload };
