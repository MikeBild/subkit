import * as prompts from "@clack/prompts";
import { printJson } from "@cli-core/format";
import {
  AI_CONNECTION_KINDS,
  AI_MODEL_ROLES,
  AI_PROVIDER_PRESETS,
  requiresAiConnectionUrl,
} from "@shared/llm-providers.ts";
import { defineCommand } from "citty";
import { resolveProfile } from "../config.ts";
import type { CreateAiConnectionBody, UpdateAiConnectionBody } from "../engine-client/settings.ts";
import { aiSetupCommands } from "./ai-setup.ts";
import { engineCommandArgs, makeClientFromArgs, withCommandErrors } from "./command-runtime.ts";
import { readSecretValue } from "./vault.ts";

const list = defineCommand({
  meta: {
    name: "list",
    description: "List AI connections in the current workspace",
  },
  args: engineCommandArgs,
  async run({ args }) {
    const client = makeClientFromArgs(args);
    return withCommandErrors(
      async () => {
        const result = await client.listAiConnections();
        if (args.json) return printJson(result);
        for (const item of result.items) {
          process.stdout.write(`${item.id}\t${item.kind}\t${item.name}\n`);
        }
      },
      { json: Boolean(args.json) },
    );
  },
});

const providers = defineCommand({
  meta: {
    name: "providers",
    description: "List AI provider presets available for named connections",
  },
  args: { json: engineCommandArgs.json },
  run({ args }) {
    if (args.json) return printJson({ items: AI_PROVIDER_PRESETS });
    for (const preset of AI_PROVIDER_PRESETS) {
      process.stdout.write(
        `${preset.id}\t${preset.label}\t${preset.group}\t${preset.defaultBaseUrl ?? "Supply --base-url"}\n`,
      );
    }
  },
});

const keyOption = {
  type: "boolean",
  description: "Read the provider key from stdin or a hidden prompt",
} as const;

async function promptForKey() {
  const value = process.stdin.isTTY
    ? await prompts.password({ message: "Provider API key" })
    : await readSecretValue();
  if (!value) throw new Error("The provider key is empty.");
  return value;
}

const add = defineCommand({
  meta: { name: "add", description: "Save a named AI connection" },
  args: {
    ...engineCommandArgs,
    name: {
      type: "string",
      description: "Connection name (defaults to the preset label)",
    },
    preset: {
      type: "string",
      description: "Provider ID from subkit ai providers",
    },
    kind: { type: "string", description: AI_CONNECTION_KINDS.join(" | ") },
    "base-url": { type: "string", description: "Protocol base URL" },
    region: {
      type: "string",
      description: "Deployment region declared by the provider",
    },
    "with-key": keyOption,
  },
  async run({ args }) {
    return withCommandErrors(
      async () => {
        if (args.preset !== undefined && args.kind !== undefined)
          throw new Error("Choose either --preset or --kind.");
        const preset = AI_PROVIDER_PRESETS.find((entry) => entry.id === args.preset);
        if (args.preset !== undefined && !preset)
          throw new Error("Unknown provider preset. Run subkit ai providers to list the IDs.");
        const kind =
          preset?.kind ?? AI_CONNECTION_KINDS.find((candidate) => candidate === args.kind);
        if (!kind)
          throw new Error("Choose a --preset or --kind. Run subkit ai providers to list presets.");
        const name = args.name ?? preset?.label;
        if (!name?.trim()) throw new Error("Supply a connection name with --name.");
        if (args["base-url"] && preset?.defaultBaseUrl && preset.group !== "local")
          throw new Error("Use --kind for a custom provider address.");
        const baseUrl =
          args["base-url"] ??
          (preset && requiresAiConnectionUrl(kind) ? preset.defaultBaseUrl : null);
        if (requiresAiConnectionUrl(kind) && !baseUrl)
          throw new Error("Supply the server address with --base-url.");
        const input: CreateAiConnectionBody = {
          name,
          kind,
          ...(baseUrl ? { base_url: baseUrl } : {}),
          ...(args.region ? { region: args.region } : {}),
        };
        const client = makeClientFromArgs(args);
        if (args["with-key"] || preset?.requiresKey) {
          const value = await promptForKey();
          if (prompts.isCancel(value)) return;
          input.api_key = value;
        }
        const created = await client.createAiConnection(input);
        if (args.json) return printJson(created);
        process.stdout.write(`${created.name}\t${created.id}\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

const edit = defineCommand({
  meta: {
    name: "edit",
    description: "Edit an AI connection or rotate its key",
  },
  args: {
    ...engineCommandArgs,
    id: { type: "positional", required: true, description: "Connection ID" },
    name: { type: "string", description: "Connection name" },
    "base-url": { type: "string", description: "Protocol base URL" },
    "default-url": {
      type: "boolean",
      description: "Restore the provider’s default URL",
    },
    "with-key": keyOption,
    "remove-key": { type: "boolean", description: "Revoke the saved key" },
  },
  async run({ args }) {
    const client = makeClientFromArgs(args);
    return withCommandErrors(
      async () => {
        if (args["with-key"] && args["remove-key"])
          throw new Error("Choose either --with-key or --remove-key.");
        if (args["base-url"] !== undefined && args["default-url"])
          throw new Error("Choose either --base-url or --default-url.");
        const changes: UpdateAiConnectionBody = {};
        if (args.name !== undefined) changes.name = args.name;
        if (args["base-url"] !== undefined) changes.base_url = args["base-url"];
        if (args["default-url"]) changes.base_url = null;
        if (args["remove-key"]) changes.api_key = null;
        if (args["with-key"]) {
          const value = await promptForKey();
          if (prompts.isCancel(value)) return;
          changes.api_key = value;
        }
        if (!Object.keys(changes).length) throw new Error("Supply at least one change.");
        const updated = await client.updateAiConnection(args.id, changes);
        if (args.json) return printJson(updated);
        process.stdout.write(`${updated.name}\t${updated.id}\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

const remove = defineCommand({
  meta: {
    name: "remove",
    description: "Remove an AI connection and revoke its key",
  },
  args: {
    ...engineCommandArgs,
    id: { type: "positional", required: true, description: "Connection ID" },
  },
  async run({ args }) {
    const client = makeClientFromArgs(args);
    return withCommandErrors(
      async () => {
        const deleted = await client.deleteAiConnection(args.id);
        if (args.json) return printJson(deleted);
        process.stdout.write("AI connection removed.\n");
      },
      { json: Boolean(args.json) },
    );
  },
});

const models = defineCommand({
  meta: {
    name: "models",
    description: "List the models offered by a named AI connection",
  },
  args: {
    ...engineCommandArgs,
    id: { type: "positional", required: true, description: "Connection ID" },
    model: {
      type: "string",
      description: "Show metadata reported for one model",
    },
  },
  async run({ args }) {
    const client = makeClientFromArgs(args);
    return withCommandErrors(
      async () => {
        const result = await client.listAiConnectionModels(args.id, args.model);
        if (args.json) return printJson(result);
        if (result.details) {
          const info = result.details;
          const advertised = (value: boolean | null) =>
            value === null ? "unknown" : value ? "yes" : "no";
          process.stdout.write(
            [
              info.model,
              `Context window (tokens): ${info.context_tokens ?? "unknown"}`,
              `Tools advertised: ${advertised(info.advertised_tools)}`,
              `Embeddings advertised: ${advertised(info.advertised_embeddings)}`,
              info.pricing
                ? `USD per million tokens: ${info.pricing.input_per_mtok} input, ${info.pricing.output_per_mtok} output. USD per request: ${info.pricing.per_request ?? "unknown"}`
                : "Provider pricing: unknown",
              "",
            ].join("\n"),
          );
          return;
        }
        for (const model of result.models) process.stdout.write(`${model}\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

const checkNames = {
  streaming: "Streaming text replies",
  tools: "Tool calls",
  strict_json: "Structured output matching a JSON schema",
  embeddings: "Embeddings",
} as const;

const roleNames: Readonly<Record<string, string>> = {
  chat: "chat",
  summarize: "summaries",
  authoring: "workflow design",
  judge: "evaluations",
  background: "background tasks",
  embeddings: "embeddings",
  transcription: "transcription",
};

const test = defineCommand({
  meta: {
    name: "test",
    description: "Preview the cost or test a model’s capabilities",
  },
  args: {
    ...engineCommandArgs,
    id: { type: "positional", required: true, description: "Connection ID" },
    model: { type: "string", required: true, description: "Model identifier" },
    run: { type: "boolean", description: "Run the previewed checks" },
    "max-usd": {
      type: "string",
      description: "Approve an estimated test cost up to this amount (0–5 USD)",
    },
    "allow-unknown-cost": {
      type: "boolean",
      description: "Accept an unknown provider price for this test",
    },
  },
  async run({ args }) {
    const client = makeClientFromArgs(args);
    return withCommandErrors(
      async () => {
        const max = args["max-usd"] === undefined ? undefined : Number(args["max-usd"]);
        if (max !== undefined && (!Number.isFinite(max) || max < 0 || max > 5))
          throw new Error("Use an amount between 0 and 5 USD.");
        const report = await client.testAiConnection(args.id, {
          model: args.model,
          run: Boolean(args.run),
          ...(max === undefined ? {} : { max_usd: max }),
          ...(args["allow-unknown-cost"] ? { allow_unknown_cost: true } : {}),
        });
        if (args.json) return printJson(report);
        const lines = [
          report.model,
          `Estimated cost: ${report.estimated_usd === null ? "unknown" : `USD ${report.estimated_usd}`}`,
        ];
        if (report.model_max_context_tokens !== undefined) {
          lines.push(`Model maximum (tokens): ${report.model_max_context_tokens ?? "unknown"}`);
          lines.push(`Allocated context (tokens): ${report.context_tokens ?? "unknown"}`);
        } else {
          lines.push(`Reported context (tokens): ${report.context_tokens ?? "unknown"}`);
        }
        for (const check of report.checks) {
          const outcome = report.results?.[check];
          const label =
            outcome === true
              ? "passed"
              : outcome === false
                ? "failed"
                : report.results
                  ? "unverified"
                  : "planned";
          lines.push(`${checkNames[check] ?? check}: ${label}`);
        }
        if (report.suggested_roles.length)
          lines.push(
            `Suggested for ${new Intl.ListFormat("en").format(report.suggested_roles.map((role) => roleNames[role] ?? role))}.`,
          );
        if (report.results?.streaming && report.results.tools === false)
          lines.push("For actions in chat, choose a model that passed the tool check.");
        process.stdout.write(`${lines.join("\n")}\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

const listRoles = defineCommand({
  meta: {
    name: "list",
    description: "List explicit workspace model assignments in fallback order",
  },
  args: engineCommandArgs,
  async run({ args }) {
    return withCommandErrors(
      async () => {
        const result = await makeClientFromArgs(args).listAiRoles();
        if (args.json) return printJson(result);
        for (const row of result.items)
          process.stdout.write(`${row.role}\t${row.connection_id}\t${row.model}\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

const setRole = defineCommand({
  meta: {
    name: "set",
    description: "Assign a primary model and up to two fallback models to a role",
  },
  args: {
    ...engineCommandArgs,
    role: {
      type: "positional",
      required: true,
      description: AI_MODEL_ROLES.join(" | "),
    },
    primary: {
      type: "positional",
      required: false,
      description: "Primary connection-id/model",
    },
    second: {
      type: "positional",
      required: false,
      description: "First fallback connection-id/model",
    },
    third: {
      type: "positional",
      required: false,
      description: "Second fallback connection-id/model",
    },
    clear: {
      type: "boolean",
      description: "Remove the assignment and use existing configuration",
    },
  },
  async run({ args }) {
    return withCommandErrors(
      async () => {
        const role = AI_MODEL_ROLES.find((value) => value === args.role);
        if (!role) throw new Error(`Choose a model role: ${AI_MODEL_ROLES.join(", ")}`);
        if (args._.length > 4) throw new Error("A role accepts at most three targets.");
        const values = [args.primary, args.second, args.third].filter((value): value is string =>
          Boolean(value),
        );
        if (args.clear ? values.length > 0 : values.length === 0)
          throw new Error("Supply model targets or --clear.");
        const targets = values.map((value) => {
          const slash = value.indexOf("/");
          if (slash < 1 || slash === value.length - 1)
            throw new Error("Use connection-id/model for every target.");
          return {
            connection_id: value.slice(0, slash),
            model: value.slice(slash + 1),
          };
        });
        const result = await makeClientFromArgs(args).setAiRole(role, targets);
        if (args.json) return printJson(result);
        process.stdout.write(`${result.role}\t${result.targets.length} assigned\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

function activeWorkspace(args: Record<string, unknown>): string {
  const profile = resolveProfile({
    engine_url: args["engine-url"] as string | undefined,
    api_key: args["api-key"] as string | undefined,
    profile: args.profile as string | undefined,
  });
  if (!profile.active_tenant_id)
    throw new Error("Select a workspace first with `subkit tenants use <workspace>`.");
  return profile.active_tenant_id;
}

const policyGet = defineCommand({
  meta: {
    name: "get",
    description: "Show the AI connection policy for the active workspace",
  },
  args: engineCommandArgs,
  async run({ args }) {
    return withCommandErrors(
      async () => {
        const workspace = activeWorkspace(args);
        const result = await makeClientFromArgs(args).getSetting("llm.connection_policy", {
          tenant: workspace,
        });
        if (args.json) return printJson(result);
        process.stdout.write(`${JSON.stringify(result.value, null, 2)}\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

const policySet = defineCommand({
  meta: {
    name: "set",
    description: "Set the AI connection policy for the active workspace (JSON object)",
  },
  args: {
    ...engineCommandArgs,
    value: {
      type: "positional",
      required: true,
      description: "Policy as a JSON object",
    },
  },
  async run({ args }) {
    return withCommandErrors(
      async () => {
        let value: unknown;
        try {
          value = JSON.parse(args.value as string);
        } catch {
          throw new Error("Policy must be valid JSON.");
        }
        if (!value || typeof value !== "object" || Array.isArray(value))
          throw new Error("Policy must be a JSON object.");
        const workspace = activeWorkspace(args);
        const result = await makeClientFromArgs(args).setSetting("llm.connection_policy", value, {
          tenant: workspace,
        });
        if (args.json) return printJson(result);
        process.stdout.write(`${JSON.stringify(result.value, null, 2)}\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

export const aiCommand = defineCommand({
  meta: { name: "ai", description: "Set up AI: providers, models, fallback and budget" },
  subCommands: {
    ...aiSetupCommands,
    providers,
    policy: defineCommand({
      meta: {
        name: "policy",
        description: "Manage the AI connection policy for the active workspace",
      },
      subCommands: { get: policyGet, set: policySet },
    }),
    roles: defineCommand({
      meta: {
        name: "roles",
        description: "Manage workspace model role assignments",
      },
      subCommands: { list: listRoles, set: setRole },
    }),
    connections: defineCommand({
      meta: { name: "connections", description: "Manage named AI connections" },
      subCommands: { list, add, edit, models, test, remove },
    }),
  },
});
