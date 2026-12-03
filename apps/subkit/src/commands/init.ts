import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as prompts from "@clack/prompts";
import { AI_SETUP_CLI_COMMAND } from "@shared/ai-setup.ts";
import {
  AI_PROVIDER_PRESETS,
  AiConnectionBaseUrl,
  BOOTSTRAP_AI_PROVIDERS,
  BOOTSTRAP_CONNECTION_PROTOCOLS,
  isWorkspaceAiProvider,
  WORKSPACE_AI_PRESETS,
} from "@shared/llm-providers.ts";
import { defineCommand } from "citty";
import {
  configPath,
  DEFAULT_ENGINE_URL,
  DEFAULT_PROFILE,
  loadConfig,
  saveProfile,
} from "../config.ts";
import { EngineClient } from "../engine-client.ts";

const CONNECTION_PROTOCOLS = BOOTSTRAP_CONNECTION_PROTOCOLS;
const LLM_PROVIDERS = [...BOOTSTRAP_AI_PROVIDERS, ...CONNECTION_PROTOCOLS] as const;
type LlmProvider = (typeof LLM_PROVIDERS)[number];

const bootstrapLabels = {
  mock: "AI test mode",
  azure: "Azure OpenAI",
  bedrock: "Amazon Bedrock",
  vertex: "Google Vertex AI",
  openai_compatible: "OpenAI-compatible server",
  anthropic_compatible: "Anthropic-compatible server",
  ollama: "Ollama",
} as const;

interface SetupOk {
  tenant_id: string;
  user_id: string;
  api_key: string;
  api_key_prefix: string;
}

interface SetupErrorBody {
  code?: string;
  message?: string;
  hint?: string;
}

interface SetupPayload {
  token: string;
  admin_email: string;
  tenant_name: string;
  llm_provider?: LlmProvider;
  llm_api_key?: string;
  llm_model?: string;
  llm_base_url?: string;
}

interface RunInitOptions {
  payload: SetupPayload;
  engine_url: string;
  profile: string;
  fetchImpl?: typeof fetch;
  saveProfileImpl?: typeof saveProfile;
  out?: (line: string) => void;
  err?: (line: string) => void;
}

interface RunInitResult {
  status: "ok" | "failed";
  exitCode: number;
  setup?: SetupOk;
  error?: { code: string; message: string; httpStatus: number };
}

const LOOPBACK_HOSTS = new Set(["localhost", "[::1]"]);

export function isLoopbackEngine(engineUrl: string): boolean {
  let host: string;
  try {
    host = new URL(engineUrl).hostname.toLowerCase();
  } catch {
    return false;
  }
  return LOOPBACK_HOSTS.has(host) || /^127(?:\.\d{1,3}){3}$/.test(host);
}

function readBootstrapTokenFile(path: string): string | null {
  try {
    return readFileSync(path, "utf8").trim() || null;
  } catch {
    return null;
  }
}

export async function runInit(opts: RunInitOptions): Promise<RunInitResult> {
  const save = opts.saveProfileImpl ?? saveProfile;
  const out = opts.out ?? ((line: string) => process.stdout.write(line));
  const err = opts.err ?? ((line: string) => process.stderr.write(line));

  const client = new EngineClient({
    engine_url: opts.engine_url,
    api_key: "",
    fetchImpl: opts.fetchImpl,
  });
  let res: Response;
  try {
    res = await client.submitSetup(opts.payload);
  } catch (e) {
    err(
      `subkit init: engine unreachable at ${opts.engine_url}: ${e instanceof Error ? e.message : String(e)}\n`,
    );
    return {
      status: "failed",
      exitCode: 2,
      error: { code: "engine_unreachable", message: "engine unreachable", httpStatus: 0 },
    };
  }

  if (res.status === 200) {
    const body = (await res.json()) as SetupOk;
    save({
      name: opts.profile,
      engine_url: opts.engine_url,
      api_key: body.api_key,
      active_tenant_id: body.tenant_id,
    });
    out(
      `subkit init: bootstrap complete — tenant ${body.tenant_id}\n` +
        `  admin_api_key prefix: ${body.api_key_prefix}\n` +
        `  profile '${opts.profile}' saved to ${configPath()}\n` +
        `  starter workflows are ready; run one now:\n` +
        `    subkit workflows run demo-httpbin-echo --follow\n` +
        `  then: subkit doctor\n`,
    );
    if (opts.payload.llm_provider === "mock")
      out("AI test mode is active. SubKit replies with sample text. No model calls or charges.\n");
    if (!opts.payload.llm_provider || opts.payload.llm_provider === "mock")
      out(`Connect an AI provider, choose the model and set the budget: ${AI_SETUP_CLI_COMMAND}\n`);
    return { status: "ok", exitCode: 0, setup: body };
  }

  let parsed: SetupErrorBody = {};
  try {
    parsed = (await res.json()) as SetupErrorBody;
  } catch {}
  const code = parsed.code ?? `http_${res.status}`;
  const message = parsed.message ?? `setup failed with HTTP ${res.status}`;
  err(`subkit init: ${message} (code=${code}, http=${res.status})\n`);
  if (parsed.hint) {
    err(`  hint: ${parsed.hint}\n`);
  } else if (code === "token_expired") {
    err(
      "  hint: the bootstrap token expires 15 minutes after engine boot — the engine reprints a fresh banner on an expired attempt; copy the new `subkit init --token <token>` command from the engine logs and re-run it.\n",
    );
  } else if (code === "in_progress") {
    err("  hint: another `subkit init` is running; wait for it, then retry with the same token.\n");
  } else if (code === "llm_unreachable") {
    err(
      "  hint: nothing was saved; check --llm-provider and --llm-api-key and run `subkit init` again with the same token.\n",
    );
  }
  if (res.status === 410) {
    err("subkit init: this engine has already been bootstrapped — run 'subkit login' instead.\n");
  }
  return {
    status: "failed",
    exitCode: 2,
    error: { code, message, httpStatus: res.status },
  };
}

async function promptForMissing(
  partial: Partial<SetupPayload> & { token: string },
): Promise<SetupPayload | null> {
  let preset = AI_PROVIDER_PRESETS.find((entry) => entry.id === partial.llm_provider);
  const isProtocol = (kind: unknown) => CONNECTION_PROTOCOLS.some((value) => value === kind);
  const fields = await prompts.group(
    {
      admin_email: () =>
        partial.admin_email
          ? Promise.resolve(partial.admin_email)
          : prompts.text({
              message: "Admin email",
              placeholder: "ops@example.com",
              validate: (v) =>
                typeof v === "string" && /.+@.+\..+/.test(v) ? undefined : "Enter a valid email",
            }),
      tenant_name: () =>
        partial.tenant_name
          ? Promise.resolve(partial.tenant_name)
          : prompts.text({
              message: "Tenant name",
              placeholder: "Acme Corp",
              validate: (v) => (typeof v === "string" && v.length > 0 ? undefined : "Required"),
            }),
      llm_provider: async () => {
        if (partial.llm_provider) return partial.llm_provider;
        const selection = await prompts.select({
          message: "AI provider or server",
          options: [
            ...AI_PROVIDER_PRESETS.map((entry) => ({
              value: entry.id,
              label: entry.label,
              hint: entry.group,
            })),
            { value: "later", label: "Set up AI later", hint: `Later: ${AI_SETUP_CLI_COMMAND}` },
            ...BOOTSTRAP_AI_PROVIDERS.filter(
              (id) => !AI_PROVIDER_PRESETS.some((entry) => entry.id === id),
            ).map((id) => ({
              value: id,
              label: isWorkspaceAiProvider(id)
                ? WORKSPACE_AI_PRESETS[id].label
                : bootstrapLabels[id],
            })),
          ],
          initialValue: "later",
        });
        if (typeof selection !== "string") return selection;
        preset = AI_PROVIDER_PRESETS.find((entry) => entry.id === selection);
        if (preset?.keyHelpUrl) prompts.log.info(`${preset.label}: ${preset.keyHelpUrl}`);
        return preset?.kind ?? selection;
      },
      llm_base_url: async ({ results }) => {
        if (!isProtocol(results.llm_provider)) return undefined;
        if (partial.llm_base_url) return partial.llm_base_url;
        return prompts.text({
          message: "AI server base URL",
          initialValue: preset?.defaultBaseUrl ?? "",
          validate: (v) =>
            AiConnectionBaseUrl.safeParse(v).success ? undefined : "Enter an HTTP(S) URL",
        });
      },
      llm_model: async ({ results }) => {
        if (!isProtocol(results.llm_provider)) return partial.llm_model;
        if (partial.llm_model) return partial.llm_model;
        return prompts.text({
          message: "AI model id",
          validate: (v) => (typeof v === "string" && v.length > 0 ? undefined : "Required"),
        });
      },
      llm_api_key: async ({ results }) => {
        if (results.llm_provider === "later") return undefined;
        if (results.llm_provider === "mock") return LOCAL_DEFAULT_LLM_API_KEY;
        if (partial.llm_api_key) return partial.llm_api_key;
        const optional = isProtocol(results.llm_provider) && preset?.requiresKey !== true;
        return prompts.password({
          message: optional ? "AI server API key (optional)" : "AI provider API key",
          validate: (v) =>
            optional || (typeof v === "string" && v.length > 0) ? undefined : "Required",
        });
      },
    },
    {
      onCancel: () => {
        prompts.cancel("subkit init: cancelled");
        process.exit(0);
      },
    },
  );

  if (
    typeof fields.admin_email !== "string" ||
    typeof fields.tenant_name !== "string" ||
    typeof fields.llm_provider !== "string"
  ) {
    return null;
  }

  return {
    token: partial.token,
    admin_email: fields.admin_email,
    tenant_name: fields.tenant_name,
    ...(fields.llm_provider === "later"
      ? {}
      : { llm_provider: fields.llm_provider as LlmProvider }),
    ...(typeof fields.llm_api_key === "string" ? { llm_api_key: fields.llm_api_key } : {}),
    ...(typeof fields.llm_model === "string" && fields.llm_model
      ? { llm_model: fields.llm_model }
      : {}),
    ...(typeof fields.llm_base_url === "string" && fields.llm_base_url
      ? { llm_base_url: fields.llm_base_url }
      : {}),
  };
}

export const LOCAL_DEFAULT_TENANT_NAME = "Local";
export const LOCAL_DEFAULT_LLM_PROVIDER = "mock" as const;
export const LOCAL_DEFAULT_LLM_API_KEY = "mock-local-no-external-account";
export const LOCAL_DEFAULT_ADMIN_EMAIL = "admin@example.com";

export function gitConfigEmail(): string | undefined {
  const res = spawnSync("git", ["config", "--get", "user.email"], { encoding: "utf8" });
  const value = res.status === 0 ? res.stdout.trim() : "";
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) ? value : undefined;
}

export const initCommand = defineCommand({
  meta: {
    name: "init",
    description: "Complete first-run engine bootstrap (consumes the token printed at engine boot)",
  },
  args: {
    token: {
      type: "string",
      description: "One-time bootstrap token printed by the engine on first boot",
      required: false,
    },
    "engine-url": {
      type: "string",
      description: "Engine base URL (defaults to http://localhost:3000)",
    },
    profile: {
      type: "string",
      description: `Profile to write the new admin key into (default: ${DEFAULT_PROFILE})`,
    },
    "admin-email": { type: "string", description: "Admin user email (skip prompt)" },
    "tenant-name": { type: "string", description: "Tenant display name (skip prompt)" },
    "llm-provider": {
      type: "string",
      description: `LLM provider: ${LLM_PROVIDERS.join("|")} (skip prompt)`,
    },
    "llm-api-key": { type: "string", description: "LLM API key (skip prompt)" },
    "llm-model": {
      type: "string",
      description:
        "Model id the key is checked with and saved as llm.model (Azure: deployment name; needed for azure and bedrock)",
    },
    "llm-base-url": { type: "string", description: "Custom LLM server base URL (skip prompt)" },
    "llm-protocol": {
      type: "string",
      description:
        "Custom LLM protocol: openai_compatible|anthropic_compatible|ollama (skip prompt)",
    },
    defaults: {
      type: "boolean",
      description:
        "Never prompt: use the local workspace name and git email when omitted. Omit the AI options to start without a provider.",
    },
  },
  async run({ args }) {
    const engineUrl =
      (args["engine-url"] as string | undefined) ??
      process.env.SUBKIT_ENGINE_URL ??
      DEFAULT_ENGINE_URL;
    let token = args.token as string | undefined;
    const tokenFile = process.env.SUBKIT_BOOTSTRAP_TOKEN_FILE;
    if (!token && tokenFile && isLoopbackEngine(engineUrl)) {
      const fromFile = readBootstrapTokenFile(tokenFile);
      if (fromFile) {
        token = fromFile;
        process.stderr.write(`subkit init: using bootstrap token from ${tokenFile}\n`);
      }
    }
    if (!token) {
      process.stderr.write(
        "subkit init: --token <token> is required.\n" +
          "  The token was printed in the engine's startup banner on first boot.\n" +
          "  (On the all-in-one Docker image, `subkit init` auto-detects it — no token needed.)\n",
      );
      process.exit(2);
    }

    const profileName =
      (args.profile as string | undefined) ?? loadConfig().active_profile ?? DEFAULT_PROFILE;

    const partial: Partial<SetupPayload> & { token: string } = { token };
    const adminEmail = args["admin-email"] as string | undefined;
    const tenantName = args["tenant-name"] as string | undefined;
    const llmProvider = args["llm-provider"] as string | undefined;
    const llmApiKey = args["llm-api-key"] as string | undefined;
    if (adminEmail) partial.admin_email = adminEmail;
    if (tenantName) partial.tenant_name = tenantName;
    if (llmProvider) {
      if (!(LLM_PROVIDERS as readonly string[]).includes(llmProvider)) {
        process.stderr.write(
          `subkit init: --llm-provider must be one of ${LLM_PROVIDERS.join(", ")}\n`,
        );
        process.exit(2);
      }
      partial.llm_provider = llmProvider as LlmProvider;
    }
    if (partial.llm_provider === "mock") partial.llm_api_key = LOCAL_DEFAULT_LLM_API_KEY;
    else if (llmApiKey) partial.llm_api_key = llmApiKey;
    const llmModel = args["llm-model"] as string | undefined;
    if (llmModel) partial.llm_model = llmModel;
    const llmBaseUrl = args["llm-base-url"] as string | undefined;
    const llmProtocol = args["llm-protocol"] as string | undefined;
    if (llmBaseUrl) partial.llm_base_url = llmBaseUrl;
    if (llmProtocol) {
      if (!CONNECTION_PROTOCOLS.some((kind) => kind === llmProtocol)) {
        process.stderr.write(
          "subkit init: --llm-protocol must be openai_compatible, anthropic_compatible, or ollama\n",
        );
        process.exit(2);
      }
      if (partial.llm_provider && partial.llm_provider !== llmProtocol) {
        process.stderr.write("subkit init: --llm-provider and --llm-protocol disagree\n");
        process.exit(2);
      }
      partial.llm_provider = llmProtocol as LlmProvider;
    }
    const custom = CONNECTION_PROTOCOLS.some((kind) => kind === partial.llm_provider);
    if (custom && args.defaults) partial.llm_api_key ??= "";
    if (args.defaults && custom && (!partial.llm_base_url || !partial.llm_model)) {
      process.stderr.write(
        "subkit init: custom protocols require --llm-base-url and --llm-model\n",
      );
      process.exit(2);
    }

    if (args.defaults) {
      partial.admin_email ??= gitConfigEmail() ?? LOCAL_DEFAULT_ADMIN_EMAIL;
      partial.tenant_name ??= LOCAL_DEFAULT_TENANT_NAME;
      if (partial.llm_provider && !partial.llm_api_key && !custom) {
        process.stderr.write(
          `subkit init: --defaults needs --llm-api-key when --llm-provider is ${partial.llm_provider}\n`,
        );
        process.exit(2);
      }
    }

    const fullyHeadless =
      partial.admin_email &&
      partial.tenant_name &&
      (!partial.llm_provider || partial.llm_api_key !== undefined) &&
      (!custom || (partial.llm_base_url && partial.llm_model));

    const payload = fullyHeadless ? (partial as SetupPayload) : await promptForMissing(partial);
    if (!payload) {
      process.stdout.write("subkit init: cancelled\n");
      return;
    }

    const result = await runInit({
      payload,
      engine_url: engineUrl,
      profile: profileName,
    });
    process.exit(result.exitCode);
  },
});
