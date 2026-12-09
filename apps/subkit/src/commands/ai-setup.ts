import * as prompts from "@clack/prompts";
import { printJson } from "@cli-core/format";
import { roundedReplyCost } from "@shared/ai-setup.ts";
import { AI_PROVIDER_PRESETS } from "@shared/llm-providers.ts";
import { defineCommand } from "citty";
import type { AiSetup, AiSetupTarget } from "../engine-client/settings.ts";
import { engineCommandArgs, makeClientFromArgs, withCommandErrors } from "./command-runtime.ts";

type Model = AiSetup["models"][number];

function money(amount: number, currency: string, digits = 2): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    return `${amount.toFixed(digits)} ${currency}`;
  }
}

export function replyCost(model: Model): string {
  if (!model.price || model.typical_reply_cost === null) return "price unknown";
  const rounded = roundedReplyCost(model.typical_reply_cost);
  return `~${money(rounded, model.price.currency, rounded > 0 && rounded < 0.01 ? 3 : 2)}/reply`;
}

export function perMillion(model: Model): string {
  if (!model.price) return "";
  const { currency } = model.price;
  return `${money(model.price.input_per_mtok, currency)} in · ${money(model.price.output_per_mtok, currency)} out per 1M tokens`;
}

function same(model: { connection_id: string; model: string }, target: AiSetupTarget | null) {
  return (
    target !== null && model.connection_id === target.connection_id && model.model === target.model
  );
}

function providerLabel(setup: AiSetup, id: string): string {
  return setup.connections.find((connection) => connection.id === id)?.label ?? id;
}

export function modelTable(setup: AiSetup): string {
  const rows = setup.models.map((model) => [
    same(model, setup.selection.primary) ? "*" : same(model, setup.selection.fallback) ? "~" : " ",
    providerLabel(setup, model.connection_id),
    model.name,
    model.model,
    replyCost(model),
  ]);
  const widths = [1, 2, 3, 4].map((column) =>
    Math.max(...rows.map((row) => row[column]?.length ?? 0), 0),
  );
  const lines = rows.map((row) =>
    [
      row[0],
      ...[1, 2, 3].map((column) => (row[column] ?? "").padEnd(widths[column - 1] ?? 0)),
      row[4],
    ].join("  "),
  );
  const states = setup.connections
    .filter((connection) => connection.status !== "ok")
    .map((connection) => `${connection.label}: ${connection.status.replaceAll("_", " ")}`);
  return [
    ...lines,
    ...(lines.length ? ["", "* answers  ~ fallback"] : ["No models yet. Run subkit ai setup."]),
    ...states,
  ].join("\n");
}

export function findTarget(setup: AiSetup, model: string, provider?: string): AiSetupTarget {
  const needle = provider?.toLowerCase();
  const connections = setup.connections.filter(
    (connection) =>
      !needle ||
      connection.id === provider ||
      connection.label.toLowerCase() === needle ||
      connection.name.toLowerCase() === needle,
  );
  if (!connections.length)
    throw new Error(`No provider matches "${provider}". Run subkit ai models.`);
  const ids = new Set(connections.map((connection) => connection.id));
  const listed = setup.models.filter(
    (entry) => entry.model === model && ids.has(entry.connection_id),
  );
  if (listed.length === 1 && listed[0]) return { connection_id: listed[0].connection_id, model };
  if (listed.length > 1)
    throw new Error(
      `Several providers offer ${model}. Add --provider with one of: ${listed.map((entry) => providerLabel(setup, entry.connection_id)).join(", ")}.`,
    );
  const [only] = connections;
  if (provider && connections.length === 1 && only) return { connection_id: only.id, model };
  throw new Error(
    `${model} is not in the model list. Run subkit ai models, or add --provider to use your own model or deployment ID.`,
  );
}

const models = defineCommand({
  meta: { name: "models", description: "List the models your AI providers offer, with prices" },
  args: {
    ...engineCommandArgs,
    refresh: { type: "boolean", description: "Read the provider lists again instead of the cache" },
  },
  async run({ args }) {
    return withCommandErrors(
      async () => {
        const setup = await makeClientFromArgs(args).getAiSetup(Boolean(args.refresh));
        if (args.json) return printJson(setup);
        process.stdout.write(`${modelTable(setup)}\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

const use = defineCommand({
  meta: { name: "use", description: "Choose the model that answers, and optionally a fallback" },
  args: {
    ...engineCommandArgs,
    model: { type: "positional", required: true, description: "Model ID from subkit ai models" },
    provider: { type: "string", description: "Provider name when several offer the model" },
    fallback: { type: "string", description: "Fallback model ID, or none" },
    "fallback-provider": { type: "string", description: "Provider of the fallback model" },
  },
  async run({ args }) {
    return withCommandErrors(
      async () => {
        const client = makeClientFromArgs(args);
        const setup = await client.getAiSetup();
        const primary = findTarget(setup, String(args.model), args.provider);
        const fallback =
          args.fallback === undefined
            ? same(primary, setup.selection.fallback)
              ? null
              : setup.selection.fallback
            : args.fallback === "none"
              ? null
              : findTarget(setup, args.fallback, args["fallback-provider"]);
        const saved = await client.putAiSelection(primary, fallback);
        if (args.json) return printJson(saved.selection);
        process.stdout.write(`${modelTable(saved)}\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

function budgetLine(
  spend: Awaited<ReturnType<ReturnType<typeof makeClientFromArgs>["getSpendLimit"]>>,
): string {
  if (!spend.countable)
    return `Budget only applies in USD; this workspace counts in ${spend.currency}.`;
  const spent = money(spend.spent_usd, "USD");
  if (spend.limit_usd === null) return `${spent} spent this month · no limit`;
  return `${spent} of ${money(spend.limit_usd, "USD")} spent this month · ${spend.state}`;
}

const budgetGet = defineCommand({
  meta: { name: "get", description: "Show this month's AI spending and limit" },
  args: engineCommandArgs,
  async run({ args }) {
    return withCommandErrors(
      async () => {
        const spend = await makeClientFromArgs(args).getSpendLimit();
        if (args.json) return printJson(spend);
        process.stdout.write(`${budgetLine(spend)}\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

export function parseBudget(value: string): number {
  if (value === "none") return 0;
  const amount = Number(value.replace(/^\$/, ""));
  if (!Number.isFinite(amount) || amount < 0)
    throw new Error("Give an amount in US dollars, or none.");
  return amount;
}

const budgetSet = defineCommand({
  meta: { name: "set", description: "Set the monthly AI limit in US dollars, or none" },
  args: {
    ...engineCommandArgs,
    amount: { type: "positional", required: true, description: "Amount in USD, or none" },
  },
  async run({ args }) {
    return withCommandErrors(
      async () => {
        const spend = await makeClientFromArgs(args).putSpendLimit(
          parseBudget(String(args.amount)),
        );
        if (args.json) return printJson(spend);
        process.stdout.write(`${budgetLine(spend)}\n`);
      },
      { json: Boolean(args.json) },
    );
  },
});

export function freeConnectionName(label: string, setup: AiSetup): string {
  const taken = new Set(setup.connections.map((connection) => connection.name.toLowerCase()));
  if (!taken.has(label.toLowerCase())) return label;
  let index = 2;
  while (taken.has(`${label} ${index}`.toLowerCase())) index += 1;
  return `${label} ${index}`;
}

interface StepSpinner {
  start(message: string): void;
  stop(message: string, code?: number): void;
}

export async function checkedStep<T>(
  spinner: StepSpinner,
  running: string,
  done: string,
  task: () => Promise<T>,
): Promise<T> {
  spinner.start(running);
  try {
    const result = await task();
    spinner.stop(done);
    return result;
  } catch (error) {
    spinner.stop(error instanceof Error ? error.message : String(error), 1);
    throw error;
  }
}

const COMMON = ["anthropic", "openai", "gemini", "openrouter", "mistral", "litellm", "bifrost"];

async function connectProvider(
  client: ReturnType<typeof makeClientFromArgs>,
  setup: AiSetup,
): Promise<boolean> {
  const presets = AI_PROVIDER_PRESETS.filter((preset) => COMMON.includes(preset.id));
  const picked = await prompts.select({
    message: "Which AI provider?",
    options: [
      ...presets.map((preset) => ({ value: preset.id, label: preset.label })),
      { value: "__other", label: "Other (list all with subkit ai providers)" },
    ],
  });
  if (prompts.isCancel(picked)) return false;
  if (picked === "__other") {
    process.stdout.write("Add it with: subkit ai connections add --preset <id> --with-key\n");
    return false;
  }
  const preset = AI_PROVIDER_PRESETS.find((entry) => entry.id === picked);
  if (!preset) return false;
  let baseUrl =
    preset.defaultBaseUrl && preset.group !== "direct" ? preset.defaultBaseUrl : undefined;
  if (!preset.defaultBaseUrl) {
    const entered = await prompts.text({
      message: `${preset.label} base URL`,
      placeholder: "http://localhost:8080/v1",
    });
    if (prompts.isCancel(entered) || !entered.trim()) return false;
    baseUrl = entered.trim();
  }
  if (preset.keyHelpUrl) prompts.log.info(`Create a key at ${preset.keyHelpUrl}`);
  const key = await prompts.password({
    message:
      preset.requiresKey === true
        ? `${preset.label} API key`
        : `${preset.label} API key (optional)`,
  });
  if (prompts.isCancel(key) || (!key && preset.requiresKey === true)) return false;
  const name = freeConnectionName(preset.label, setup);
  await checkedStep(prompts.spinner(), "Checking the connection", `${name} connected`, () =>
    client.createAiConnection({
      name,
      kind: preset.kind,
      preset_id: preset.id,
      ...(baseUrl ? { base_url: baseUrl } : {}),
      ...(key ? { api_key: key } : {}),
      discover_model: true,
    }),
  );
  return true;
}

async function pickModel(setup: AiSetup, message: string, exclude: AiSetupTarget | null) {
  const choices = setup.models.filter((model) => !same(model, exclude));
  if (!choices.length) return null;
  const picked = await prompts.select({
    message,
    options: choices.map((model, index) => ({
      value: index,
      label: `${model.name} · ${providerLabel(setup, model.connection_id)}`,
      hint: [model.recommended ? "recommended" : "", replyCost(model)].filter(Boolean).join(" · "),
    })),
  });
  if (prompts.isCancel(picked)) return undefined;
  const model = choices[picked as number];
  return model ? { connection_id: model.connection_id, model: model.model } : null;
}

const setupCommand = defineCommand({
  meta: { name: "setup", description: "Set up AI step by step: provider, model, fallback, budget" },
  args: engineCommandArgs,
  async run({ args }) {
    return withCommandErrors(async () => {
      if (!process.stdin.isTTY)
        throw new Error(
          "subkit ai setup is interactive. Use subkit ai connections add, subkit ai use and subkit ai budget set in scripts.",
        );
      const client = makeClientFromArgs(args);
      prompts.intro("AI & models");
      let setup = await client.getAiSetup();
      if (!setup.connections.length || setup.next_step === "connect") {
        prompts.log.info(
          "Anthropic and OpenAI don't let other apps such as SubKit use a Claude or ChatGPT subscription without their approval. SubKit uses an API key billed by usage; the monthly budget caps the cost.",
        );
        if (!(await connectProvider(client, setup))) return prompts.outro("Nothing changed.");
        setup = await client.getAiSetup(true);
      } else {
        const more = await prompts.confirm({
          message: "Add another provider?",
          initialValue: false,
        });
        if (prompts.isCancel(more)) return prompts.outro("Nothing changed.");
        if (more && (await connectProvider(client, setup))) setup = await client.getAiSetup(true);
      }
      const primary = await pickModel(setup, "Which model answers?", null);
      if (primary === undefined) return prompts.outro("Nothing changed.");
      if (primary === null)
        return prompts.outro("No models listed. Run subkit ai use <model> --provider <name>.");
      const wantsFallback = await prompts.confirm({
        message: "Use a fallback model if the provider fails?",
        initialValue: true,
      });
      if (prompts.isCancel(wantsFallback)) return prompts.outro("Nothing changed.");
      const fallback = wantsFallback
        ? ((await pickModel(setup, "Fallback model", primary)) ?? null)
        : null;
      setup = await client.putAiSelection(primary, fallback);
      const limit = await prompts.select({
        message: "How much may SubKit spend on AI each month?",
        options: [
          { value: "20", label: "$20" },
          { value: "50", label: "$50" },
          { value: "200", label: "$200" },
          { value: "custom", label: "Other amount" },
          { value: "none", label: "No limit" },
          { value: "keep", label: "Keep the current limit" },
        ],
      });
      if (!prompts.isCancel(limit) && limit !== "keep") {
        const amount =
          limit === "custom"
            ? await prompts.text({ message: "Amount in US dollars" })
            : String(limit);
        if (!prompts.isCancel(amount)) await client.putSpendLimit(parseBudget(String(amount)));
      }
      process.stdout.write(`${modelTable(setup)}\n`);
      prompts.outro("AI is set up.");
    });
  },
});

export const aiSetupCommands = {
  setup: setupCommand,
  models,
  use,
  budget: defineCommand({
    meta: { name: "budget", description: "Show or set the monthly AI budget" },
    subCommands: { get: budgetGet, set: budgetSet },
  }),
};
