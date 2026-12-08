import { randomBytes } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { LOCAL_MODEL_SERVER_KEY } from "@shared/local-model-server.ts";
import type { z } from "zod";
import { envSnapshot, readEnv } from "../env.ts";
import { isModelSettingLeaf, modelProviderMismatch } from "../llm/model-catalog-view.ts";
import {
  ConfigLoaderError,
  RestartRequiredError,
  ScopeViolationError,
  ValidationError,
} from "./errors.ts";
import { parseConfigDocument, safeParseConfigDocument } from "./non-removable-scopes.ts";
import {
  applyLocalWorkspaceProfile,
  deviceProfileFromEnv,
  setDeviceProfile,
} from "./process-bindings.ts";
import { inspectRetiredMcpSections, retiredSectionMessage } from "./retired-sections.ts";
import { type Config, DEPLOYMENT_MODES, type DeploymentMode } from "./schema.ts";
import { dottedPath, findLeafByPath, listConfigLeaves, setDeep } from "./walk.ts";

export type SourceTag = "override" | "tenant" | "global" | "default";

export interface SourceMap {
  [dottedKey: string]: SourceTag;
}

export interface Diagnostics {
  source_map: SourceMap;
  pending_restart_keys: string[];
  override_keys: string[];
}

interface LoaderState {
  config: Config;
  configPath: string;
  statelessRuntime: boolean;
  pendingRestartKeys: Set<string>;
  overrideKeys: Set<string>;
  globalSourceMap: SourceMap;
}

let _state: LoaderState | null = null;
let _writeLock: Promise<void> = Promise.resolve();

export {
  ConfigLoaderError,
  RestartRequiredError,
  ScopeViolationError,
  ValidationError,
} from "./errors.ts";

function getDeep(source: Record<string, unknown>, leafPath: string[]): unknown {
  let cursor: unknown = source;
  for (const segment of leafPath) {
    if (typeof cursor !== "object" || cursor === null) return undefined;
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

export const DEPLOYMENT_MODE_ENV = "SUBKIT_DEPLOYMENT_MODE";

function deploymentModeSeed(env: Record<string, string | undefined>): DeploymentMode {
  const raw = env[DEPLOYMENT_MODE_ENV]?.trim().toLowerCase();
  if (!raw) return "server";
  if (!(DEPLOYMENT_MODES as readonly string[]).includes(raw))
    throw new ConfigLoaderError(
      `${DEPLOYMENT_MODE_ENV} must be server or local_workspace; got "${env[DEPLOYMENT_MODE_ENV]}"`,
    );
  return raw as DeploymentMode;
}

function collectBootstrapEnvSeeds(
  env: Record<string, string | undefined>,
): Record<string, unknown> {
  const seeds: Record<string, unknown> = {};
  if (env.DATABASE_URL) setDeep(seeds, ["database", "url"], env.DATABASE_URL);
  if (env.SUBKIT_PUBLIC_BASE_URL)
    setDeep(seeds, ["server", "public_base_url"], env.SUBKIT_PUBLIC_BASE_URL);
  if (env.PORT) {
    const port = Number(env.PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
      throw new ConfigLoaderError(`PORT must be an integer in [1, 65535]; got "${env.PORT}"`);
    }
    setDeep(seeds, ["server", "port"], port);
  }

  const objectStoreBindings: Array<[string, string]> = [
    ["OBJECT_STORAGE_ENDPOINT", "endpoint"],
    ["OBJECT_STORAGE_REGION", "region"],
    ["OBJECT_STORAGE_BUCKET", "bucket"],
    ["OBJECT_STORAGE_ACCESS_KEY_ID", "access_key_id"],
    ["OBJECT_STORAGE_SECRET_ACCESS_KEY", "secret_access_key"],
    ["OBJECT_STORAGE_SESSION_TOKEN", "session_token"],
  ];
  for (const [envKey, leaf] of objectStoreBindings) {
    if (env[envKey]) setDeep(seeds, ["storage", "object_store", leaf], env[envKey]);
  }
  if (env.OBJECT_STORAGE_BACKEND) {
    const backend = env.OBJECT_STORAGE_BACKEND.trim().toLowerCase();
    if (backend !== "s3" && backend !== "filesystem") {
      throw new ConfigLoaderError(
        `OBJECT_STORAGE_BACKEND must be s3 or filesystem; got "${env.OBJECT_STORAGE_BACKEND}"`,
      );
    }
    setDeep(seeds, ["storage", "backend"], backend);
  }
  setDeep(seeds, ["deployment", "mode"], deploymentModeSeed(env));
  if (env.OBJECT_STORAGE_ROOT) {
    setDeep(seeds, ["storage", "filesystem", "root"], env.OBJECT_STORAGE_ROOT);
  }
  const pathStyle = env.OBJECT_STORAGE_PATH_STYLE ?? env.OBJECT_STORAGE_FORCE_PATH_STYLE;
  if (
    env.OBJECT_STORAGE_PATH_STYLE !== undefined &&
    env.OBJECT_STORAGE_FORCE_PATH_STYLE !== undefined &&
    env.OBJECT_STORAGE_PATH_STYLE !== env.OBJECT_STORAGE_FORCE_PATH_STYLE
  ) {
    throw new ConfigLoaderError(
      "OBJECT_STORAGE_PATH_STYLE and OBJECT_STORAGE_FORCE_PATH_STYLE disagree",
    );
  }
  if (pathStyle !== undefined) {
    const raw = pathStyle.toLowerCase();
    if (!["true", "false", "1", "0"].includes(raw)) {
      throw new ConfigLoaderError(
        `OBJECT_STORAGE_PATH_STYLE must be true/false/1/0; got "${pathStyle}"`,
      );
    }
    setDeep(seeds, ["storage", "object_store", "force_path_style"], raw === "true" || raw === "1");
  }
  return seeds;
}

export function _defaultConfigPathForTests(env: Record<string, string | undefined>): string {
  return defaultConfigPath(env);
}

function defaultConfigPath(env: Record<string, string | undefined>): string {
  const envOverride = env.SUBKIT_CONFIG;
  if (envOverride) return path.resolve(envOverride);
  const cfgDir = env.CONFIGURATION_DIRECTORY;
  if (cfgDir) return path.resolve(cfgDir, "subkit.config.json");
  if (env.NODE_ENV === "production") return "/etc/subkit/subkit.config.json";
  return path.resolve(process.cwd(), "subkit.config.json");
}

async function readConfigFile(configPath: string): Promise<unknown> {
  try {
    const raw = await fs.readFile(configPath, "utf8");
    if (!raw.trim()) return {};
    return JSON.parse(raw) as unknown;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    if (err instanceof SyntaxError) {
      throw new ConfigLoaderError(
        `subkit.config.json at ${configPath} is invalid JSON: ${err.message}`,
      );
    }
    throw err;
  }
}

async function atomicWrite(configPath: string, content: string): Promise<void> {
  const dir = path.dirname(configPath);
  const tmp = `${configPath}.tmp`;

  await fs.mkdir(dir, { recursive: true, mode: 0o700 });

  const fileHandle = await fs.open(tmp, "w", 0o600);
  try {
    await fileHandle.writeFile(content);
    await fileHandle.sync();
  } finally {
    await fileHandle.close();
  }

  await syncDirectory(dir);

  await fs.rename(tmp, configPath);
}

async function syncDirectory(dir: string): Promise<boolean> {
  try {
    const dirHandle = await fs.open(dir, "r");
    try {
      await dirHandle.sync();
    } finally {
      await dirHandle.close();
    }
    return true;
  } catch {
    return false;
  }
}

type LoggingModule = typeof import("../logging/logger.ts");

async function withLogging(use: (logging: LoggingModule) => void): Promise<boolean> {
  try {
    use(await import("../logging/logger.ts"));
    return true;
  } catch {
    return false;
  }
}

function buildSourceMap(raw: Record<string, unknown>): SourceMap {
  const map: SourceMap = {};
  for (const leaf of listConfigLeaves()) {
    const dotted = dottedPath(leaf);
    const fromFile = getDeep(raw, leaf.path);
    if (fromFile !== undefined) {
      map[dotted] = "global";
      continue;
    }
    map[dotted] = "default";
  }
  return map;
}

function deepMergeReplaceArrays<T>(base: T, overlay: unknown): T {
  if (overlay === undefined || overlay === null) return base;
  if (typeof overlay !== "object" || Array.isArray(overlay)) {
    return overlay as T;
  }
  if (typeof base !== "object" || base === null || Array.isArray(base)) {
    return overlay as T;
  }
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(overlay as Record<string, unknown>)) {
    if (value === null) continue;
    out[key] = deepMergeReplaceArrays(out[key], value);
  }
  return out as T;
}

function applyTenantOverlay(global: Config, tenantId: string): Config {
  const overlay = global.tenants?.[tenantId];
  if (!overlay) return global;
  const merged = deepMergeReplaceArrays(global, overlay) as Config;
  const openai = overlay.llm?.providers?.openai;
  if (openai?.base_url !== undefined) {
    const workspaceKey =
      openai.api_key ?? (overlay.llm?.provider === "openai" ? overlay.llm.api_key : undefined);
    if (!workspaceKey) merged.llm.providers.openai.base_url = global.llm.providers.openai.base_url;
    else if (workspaceKey !== LOCAL_MODEL_SERVER_KEY) merged.llm.providers.openai.base_url = "";
  }
  const provider = merged.llm.provider;
  if (!provider) return merged;
  const target = getDeep(merged, ["llm", "providers", provider]);
  if (!target || typeof target !== "object") return merged;
  const fields: Record<string, unknown> = {};
  const boundProvider = getDeep(overlay, ["llm", "provider"]);
  for (const field of ["api_key", "model"]) {
    const generic = getDeep(overlay, ["llm", field]);
    const specific = getDeep(overlay, ["llm", "providers", provider, field]);
    if (generic !== undefined && specific === undefined && field in target) {
      if (boundProvider === provider || generic === "") fields[field] = generic;
      else if (field === "api_key") fields[field] = "";
    }
  }
  const resolved = deepMergeReplaceArrays(merged, { llm: { providers: { [provider]: fields } } });
  for (const field of ["api_key", "model"]) {
    const effective = getDeep(resolved, ["llm", "providers", provider, field]);
    if (typeof effective === "string")
      setDeep(resolved as unknown as Record<string, unknown>, ["llm", field], effective);
  }
  return resolved;
}

export function modelSettingMismatch(
  config: Config,
  leafPath: readonly string[],
  value: unknown,
  tenantId?: string,
): string | null {
  const [section, leaf] = leafPath;
  if (leafPath.length !== 2 || section !== "llm" || !leaf || !isModelSettingLeaf(leaf)) {
    return null;
  }
  const effective = tenantId ? applyTenantOverlay(config, tenantId) : config;
  return modelProviderMismatch(effective.llm, leaf, value);
}

function serialize(config: Config): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}

function mirrorGenericLlmKey(
  cfg: Config,
  opts: { overwriteApiKey?: boolean; overwriteModel?: boolean } = {},
): void {
  const provider = cfg.llm.provider;
  if (!provider) return;
  const providers = cfg.llm.providers as Record<
    string,
    { api_key?: string; model?: string } | undefined
  >;
  const target = providers[provider];
  if (!target || typeof target !== "object") return;
  if ("api_key" in target) {
    if (opts.overwriteApiKey) {
      target.api_key = cfg.llm.api_key;
    } else if (cfg.llm.api_key && !target.api_key) {
      target.api_key = cfg.llm.api_key;
    }
  }
  if ("model" in target) {
    if (opts.overwriteModel) {
      target.model = cfg.llm.model;
    } else if (cfg.llm.model && !target.model) {
      target.model = cfg.llm.model;
    }
  }
}

export async function loadConfig(
  opts: { env?: Record<string, string | undefined>; configPathOverride?: string } = {},
): Promise<Config> {
  const env = opts.env ?? envSnapshot();
  const statelessRuntime = env.NODE_ENV === "production" && opts.configPathOverride === undefined;
  const configPath = statelessRuntime
    ? "<postgresql-runtime-config>"
    : (opts.configPathOverride ?? defaultConfigPath(env));

  const fileRaw = statelessRuntime ? {} : await readConfigFile(configPath);
  const fileObj =
    typeof fileRaw === "object" && fileRaw !== null ? (fileRaw as Record<string, unknown>) : {};

  const seeds = collectBootstrapEnvSeeds(env);

  const mergedObj = deepMergeReplaceArrays(
    deepMergeReplaceArrays({} as Record<string, unknown>, seeds),
    fileObj,
  ) as Record<string, unknown>;
  mergedObj.deployment = {
    ...((mergedObj.deployment as object | undefined) ?? {}),
    mode: deploymentModeSeed(env),
  };

  const databaseUrlInConfig = (mergedObj.database as Record<string, unknown> | undefined)?.url;
  const databaseUrlInEnv = env.DATABASE_URL;
  if ((databaseUrlInConfig === undefined || databaseUrlInConfig === "") && databaseUrlInEnv) {
    mergedObj.database = {
      ...((mergedObj.database as object) ?? {}),
      url: databaseUrlInEnv,
    };
  } else if (
    typeof databaseUrlInConfig === "string" &&
    databaseUrlInConfig !== "" &&
    databaseUrlInEnv &&
    databaseUrlInEnv !== databaseUrlInConfig
  ) {
    const { logger } = await import("../logging/logger.ts");
    logger.warn({
      module: "config",
      msg: "DATABASE_URL env differs from database.url in config; config wins",
    });
  }

  const retired = inspectRetiredMcpSections(mergedObj);
  if (retired.offenders.length > 0) {
    throw new ConfigLoaderError(retiredSectionMessage(configPath, retired.offenders));
  }
  if (retired.dropped.length > 0) {
    const { logger } = await import("../logging/logger.ts");
    logger.warn({
      module: "config",
      action: "retired_mcp_section.dropped",
      msg: "retired MCP config section held nothing and was dropped — remove it from the file",
      paths: retired.dropped,
      config_path: configPath,
    });
  }

  let parsed: Config;
  try {
    parsed = parseConfigDocument(mergedObj);
  } catch (err) {
    if (err instanceof Error && "issues" in err) {
      const issues = (err as z.ZodError).issues
        .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("\n");
      throw new ConfigLoaderError(
        `subkit.config.json validation failed at ${configPath}:\n${issues}\n\nSet missing values via the Cockpit, settings HTTP/MCP API, or \`subkit settings configure\`.`,
      );
    }
    throw err;
  }

  mirrorGenericLlmKey(parsed);
  setDeviceProfile(deviceProfileFromEnv(env));
  applyLocalWorkspaceProfile(parsed);

  let needsPersist = false;
  let generatedSessionSecret = false;
  if (!parsed.auth.session.secret) {
    parsed.auth.session.secret = randomBytes(32).toString("hex");
    needsPersist = true;
    generatedSessionSecret = true;
  }

  if (needsPersist && !statelessRuntime) {
    await atomicWrite(configPath, serialize(parsed));
    const { logger } = await import("../logging/logger.ts");
    if (generatedSessionSecret) {
      logger.info({
        module: "config",
        msg: "auth.session.secret was empty; generated a new value and persisted",
      });
    }
  }

  await withLogging(({ logger }) => {
    const sourceMap = buildSourceMap(mergedObj);
    const tally = { override: 0, global: 0, default: 0 };
    for (const src of Object.values(sourceMap)) {
      if (src === "override") tally.override += 1;
      else if (src === "global") tally.global += 1;
      else if (src === "default") tally.default += 1;
    }
    logger.info({
      module: "config",
      action: "loaded",
      msg: statelessRuntime
        ? "bootstrap seed resolved; PostgreSQL runtime configuration will become authoritative"
        : "config resolved",
      config_path: configPath,
      stateless_runtime: statelessRuntime,
      tenant_overlay_count: Object.keys(parsed.tenants ?? {}).length,
      ...tally,
    });
  });

  _state = {
    config: parsed,
    configPath,
    statelessRuntime,
    pendingRestartKeys: new Set(),
    overrideKeys: new Set(),
    globalSourceMap: buildSourceMap(mergedObj),
  };

  return parsed;
}

function deepFreeze<T>(obj: T): T {
  if (obj === null || typeof obj !== "object") return obj;
  if (Object.isFrozen(obj)) return obj;
  for (const v of Object.values(obj as Record<string, unknown>)) deepFreeze(v);
  return Object.freeze(obj);
}

const _bootConsumers = new Set<string>();
let _bootCompleteEmitted = false;

export function recordBootConsumer(name: string): void {
  if (_bootCompleteEmitted) return;
  _bootConsumers.add(name);
}

export async function emitBootComplete(): Promise<void> {
  if (_bootCompleteEmitted) return;
  _bootCompleteEmitted = true;
  await withLogging(({ logger }) => {
    logger.info({
      module: "config",
      action: "boot.complete",
      msg: "config consumers wired",
      consumers: [..._bootConsumers].sort(),
      consumer_count: _bootConsumers.size,
    });
  });
}

export function _resetBootConsumersForTests(): void {
  _bootConsumers.clear();
  _bootCompleteEmitted = false;
}

let _readCounter: Map<string, number> | null = null;
let _readSamplingEnabled = false;

export function _enableReadSamplingForTests(): Map<string, number> {
  _readCounter = new Map();
  _readSamplingEnabled = true;
  return _readCounter;
}

export function _disableReadSamplingForTests(): void {
  _readCounter = null;
  _readSamplingEnabled = false;
}

export function isConfigLoaded(): boolean {
  return _state !== null;
}

export function getConfig(tenantId?: string): Config {
  if (_state === null) {
    throw new ConfigLoaderError("getConfig() called before loadConfig()");
  }
  if (_readSamplingEnabled && _readCounter) {
    const key = tenantId ? `tenant:${tenantId}` : "global";
    _readCounter.set(key, (_readCounter.get(key) ?? 0) + 1);
  }
  if (!tenantId) return deepFreeze(_state.config);
  return deepFreeze(applyTenantOverlay(_state.config, tenantId));
}

export function getConfigPath(): string {
  if (_state === null) {
    throw new ConfigLoaderError("getConfigPath() called before loadConfig()");
  }
  return _state.configPath;
}

export function getDiagnostics(): Diagnostics {
  if (_state === null) {
    throw new ConfigLoaderError("getDiagnostics() called before loadConfig()");
  }
  return {
    source_map: { ..._state.globalSourceMap },
    pending_restart_keys: [..._state.pendingRestartKeys],
    override_keys: [..._state.overrideKeys],
  };
}

export function installRuntimeConfig(document: unknown): Config {
  if (_state === null) {
    throw new ConfigLoaderError("installRuntimeConfig() called before loadConfig()");
  }
  const parsed = parseConfigDocument(document);
  parsed.deployment.mode = _state.config.deployment.mode;
  mirrorGenericLlmKey(parsed);
  applyLocalWorkspaceProfile(parsed);
  _state.config = parsed;
  _state.globalSourceMap = buildSourceMap(parsed as unknown as Record<string, unknown>);
  _state.pendingRestartKeys.clear();
  return parsed;
}

export async function emitRequiresRestartPendingIfAny(): Promise<void> {
  if (_state === null) return;
  const pending = _state.pendingRestartKeys;
  if (pending.size === 0) return;
  await withLogging(({ logger }) => {
    logger.warn({
      module: "config",
      action: "requires_restart_pending",
      msg: "config writes pending restart — engine has not picked up the new value yet",
      pending_restart_keys: [...pending].sort(),
      pending_count: pending.size,
    });
  });
}

export interface SetConfigKeyOptions {
  tenantId?: string;
  force?: boolean;
}

export interface SetConfigKeyResult {
  before: unknown;
  after: unknown;
  requiresRestart: boolean;
  scope: "global" | `tenant:${string}`;
  leafPath: string;
  reconfigureFailed?: boolean;
}

async function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = _writeLock.then(fn, fn);
  _writeLock = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function bindDesktopOpenAiEndpoint(
  document: Record<string, unknown>,
  tenantId: string | undefined,
  baseUrl: string,
  changes: Record<string, unknown>,
): void {
  if (
    !tenantId ||
    changes["llm.provider"] !== "openai" ||
    !changes["llm.api_key"] ||
    typeof changes["llm.model"] !== "string"
  ) {
    throw new ConfigLoaderError("Desktop AI setup requires a workspace, model and workspace key");
  }
  setDeep(document, ["tenants", tenantId, "llm", "providers", "openai"], { base_url: baseUrl });
}

export async function setDesktopOpenAiAccess(
  tenantId: string,
  apiKey: string,
  model: string,
  baseUrl: string,
): Promise<void> {
  await withWriteLock(async () => {
    const state = _state;
    if (!state) throw new ConfigLoaderError("Desktop AI setup requires a loaded configuration");
    const document = structuredClone(state.config) as unknown as Record<string, unknown>;
    const changes = { "llm.provider": "openai", "llm.api_key": apiKey, "llm.model": model };
    for (const [path, value] of Object.entries(changes)) {
      setDeep(document, ["tenants", tenantId, ...path.split(".")], value);
    }
    bindDesktopOpenAiEndpoint(document, tenantId, baseUrl, changes);
    const config = parseConfigDocument(document);
    const mismatch = modelSettingMismatch(config, ["llm", "model"], model, tenantId);
    if (mismatch) throw new ValidationError(mismatch, ["llm", "model"], "string");
    if (!state.statelessRuntime) await atomicWrite(state.configPath, serialize(config));
    state.config = config;
  });
}

export async function setConfigKey(
  leafPathInput: string | string[],
  value: unknown,
  opts: SetConfigKeyOptions = {},
): Promise<SetConfigKeyResult> {
  if (_state === null) {
    throw new ConfigLoaderError("setConfigKey() called before loadConfig()");
  }

  const leafPath = Array.isArray(leafPathInput) ? leafPathInput : leafPathInput.split(".");
  const leaf = findLeafByPath(leafPath);
  if (!leaf) {
    throw new ScopeViolationError(`unknown setting path: ${leafPath.join(".")}`);
  }

  if (opts.tenantId && leaf.meta.scope !== "tenant") {
    throw new ScopeViolationError(
      `${leafPath.join(".")} is scope="global"; cannot be set per-tenant`,
    );
  }

  const innerSchema = (leaf.schema as { def?: unknown }).def ? leaf.schema : leaf.schema;
  const parseResult = innerSchema.safeParse(value);
  if (!parseResult.success) {
    const issue = parseResult.error.issues[0];
    if (!issue) {
      throw new ValidationError("validation_failed", leafPath, leaf.kind);
    }
    throw new ValidationError(issue.message, [...leafPath, ...(issue.path as string[])], leaf.kind);
  }
  const validatedValue = parseResult.data;

  const requiresRestart = !!leaf.meta.requiresRestart;
  if (requiresRestart && readEnv("NODE_ENV") === "production" && !opts.force) {
    throw new RestartRequiredError(
      `${leafPath.join(".")} requires a restart in production. Re-run with the --force flag ` +
        `(subkit settings set … --force) to apply it now; the write takes effect in this process ` +
        `immediately, and "restart" only matters for other running instances.`,
    );
  }

  return withWriteLock(async () => {
    const state = _state as LoaderState;
    let updatedConfig: Config;
    let beforeValue: unknown;

    if (opts.tenantId) {
      const tenants = { ...(state.config.tenants ?? {}) };
      const existingOverlay = (tenants[opts.tenantId] as Record<string, unknown> | undefined) ?? {};
      const newOverlay = JSON.parse(JSON.stringify(existingOverlay)) as Record<string, unknown>;
      beforeValue = getDeep(newOverlay, leafPath);
      setDeep(newOverlay, leafPath, validatedValue);
      tenants[opts.tenantId] = newOverlay as never;
      updatedConfig = { ...state.config, tenants };

      if (
        leafPath.length === 2 &&
        leafPath[0] === "llm" &&
        leafPath[1] === "provider" &&
        beforeValue !== validatedValue
      ) {
        setDeep(newOverlay, ["llm", "api_key"], "");
      }
      if (
        leafPath.length === 2 &&
        leafPath[0] === "llm" &&
        (leafPath[1] === "api_key" || leafPath[1] === "model")
      ) {
        const provider = applyTenantOverlay(updatedConfig, opts.tenantId).llm.provider;
        const targetLeaf = leafPath[1];
        if (provider)
          setDeep(newOverlay, ["llm", "providers", provider, targetLeaf], validatedValue);
      }
    } else {
      const next = JSON.parse(JSON.stringify(state.config)) as Config;
      beforeValue = getDeep(next as unknown as Record<string, unknown>, leafPath);
      setDeep(next as unknown as Record<string, unknown>, leafPath, validatedValue);
      updatedConfig = next;
    }

    if (
      !opts.tenantId &&
      leafPath.length === 2 &&
      leafPath[0] === "llm" &&
      leafPath[1] === "provider" &&
      beforeValue !== validatedValue
    ) {
      setDeep(updatedConfig as unknown as Record<string, unknown>, ["llm", "api_key"], "");
    }

    const fullParse = safeParseConfigDocument(updatedConfig);
    if (!fullParse.success) {
      const issue = fullParse.error.issues[0];
      throw new ValidationError(
        issue?.message ?? "validation_failed",
        issue?.path as string[],
        leaf.kind,
      );
    }

    const mismatch = modelSettingMismatch(fullParse.data, leafPath, validatedValue, opts.tenantId);
    if (mismatch) throw new ValidationError(mismatch, leafPath, leaf.kind);

    mirrorGenericLlmKey(fullParse.data, {
      overwriteApiKey:
        !opts.tenantId &&
        leafPath.length === 2 &&
        leafPath[0] === "llm" &&
        leafPath[1] === "api_key",
      overwriteModel:
        !opts.tenantId && leafPath.length === 2 && leafPath[0] === "llm" && leafPath[1] === "model",
    });

    if (!state.statelessRuntime) {
      await atomicWrite(state.configPath, serialize(fullParse.data));
    }

    state.config = fullParse.data;
    if (!opts.tenantId) state.globalSourceMap[dottedPath(leaf)] = "global";
    if (requiresRestart) state.pendingRestartKeys.add(dottedPath(leaf));

    await withLogging(({ logger }) => {
      logger.info({
        module: "config",
        action: "setting.applied",
        msg: "config leaf applied",
        leaf: dottedPath(leaf),
        scope: opts.tenantId ? `tenant:${opts.tenantId}` : "global",
        sensitive: !!leaf.meta.secret,
        requires_restart: requiresRestart,
        changed: JSON.stringify(beforeValue) !== JSON.stringify(validatedValue),
      });
    });

    if (leaf.path[0] === "log") {
      await withLogging(({ reconfigureLogger }) => {
        reconfigureLogger({
          level: fullParse.data.log.level,
          format: fullParse.data.log.format,
        });
      });
    }

    let reconfigureFailed = false;
    if (leaf.path[0] === "observability") {
      await withLogging(({ reconfigureObservability }) => {
        reconfigureObservability({
          field_truncation_chars: fullParse.data.observability.field_truncation_chars,
          service_name: fullParse.data.observability.otlp.service_name,
          deployment_environment: fullParse.data.observability.deployment_environment,
        });
      });
      try {
        const { reconfigureTracing } = await import("../observability/tracing.ts");
        await reconfigureTracing();
      } catch (err) {
        reconfigureFailed = true;
        const { logger } = await import("../logging/logger.ts");
        logger.warn({
          module: "config",
          action: "observability.reconfigure_failed",
          msg: "tracing reconfigure failed after settings.changed",
          leaf: dottedPath(leaf),
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return {
      before: beforeValue,
      after: validatedValue,
      requiresRestart: requiresRestart || reconfigureFailed,
      scope: opts.tenantId ? `tenant:${opts.tenantId}` : "global",
      leafPath: dottedPath(leaf),
      reconfigureFailed,
    };
  });
}

export function _resetConfigForTests(): void {
  _state = null;
  setDeviceProfile("standard");
  _writeLock = Promise.resolve();
}
