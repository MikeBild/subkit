export const AI_SETUP_STEPS = ["connect", "model", "fallback", "budget"] as const;
export type AiSetupStep = (typeof AI_SETUP_STEPS)[number];

export const AI_SETUP_NEXT_STEPS = ["connect", "choose_model", "ready"] as const;
export type AiSetupNextStep = (typeof AI_SETUP_NEXT_STEPS)[number];

export const AI_SETUP_CONNECTION_STATES = [
  "ok",
  "key_rejected",
  "unreachable",
  "unsupported",
  "policy_refused",
] as const;
export type AiSetupConnectionState = (typeof AI_SETUP_CONNECTION_STATES)[number];

export const AI_CONNECTION_CHECK_CODES = [
  "ai_connection_key_rejected",
  "ai_connection_quota_exhausted",
  "ai_connection_model_not_found",
  "ai_connection_timeout",
  "ai_connection_model_refused",
] as const;
export type AiConnectionCheckCode = (typeof AI_CONNECTION_CHECK_CODES)[number];

export const AI_SELECTION_CHECK_STATES = ["none", "pending", "passed", "failed"] as const;
export type AiSelectionCheckState = (typeof AI_SELECTION_CHECK_STATES)[number];

export function isAiConnectionCheckCode(code: unknown): code is AiConnectionCheckCode {
  return AI_CONNECTION_CHECK_CODES.some((candidate) => candidate === code);
}

export const TYPICAL_REPLY_TOKENS = Object.freeze({ input: 3_000, output: 600 });

export const AI_SETUP_COCKPIT_PATH = "/cockpit/settings?area=ai";
export const AI_SETUP_CLI_COMMAND = "subkit ai setup";

export function typicalReplyCost(inputPerMtok: number, outputPerMtok: number): number {
  return (
    (TYPICAL_REPLY_TOKENS.input * inputPerMtok + TYPICAL_REPLY_TOKENS.output * outputPerMtok) /
    1_000_000
  );
}

export function roundedReplyCost(cost: number): number {
  if (cost <= 0) return 0;
  if (cost < 0.001) return 0.001;
  if (cost < 0.01) return Math.ceil(cost * 1_000) / 1_000;
  return Math.round(cost * 100) / 100;
}

const NAME_WORDS: Readonly<Record<string, string>> = Object.freeze({
  gpt: "GPT",
  claude: "Claude",
  gemini: "Gemini",
  mini: "mini",
  nano: "nano",
  pro: "Pro",
  flash: "Flash",
  lite: "Lite",
  haiku: "Haiku",
  sonnet: "Sonnet",
  opus: "Opus",
  fable: "Fable",
  turbo: "Turbo",
  mistral: "Mistral",
  llama: "Llama",
  qwen: "Qwen",
  deepseek: "DeepSeek",
});

export function readableModelName(modelId: string): string {
  const id = (modelId.split("/").pop() ?? modelId)
    .replace(/-\d{4}-\d{2}-\d{2}$/, "")
    .replace(/-\d{8}$/, "");
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/.exec(id);
  if (claude?.[1] && claude[2])
    return `Claude ${NAME_WORDS[claude[1]] ?? capitalize(claude[1])} ${claude[3] ? `${claude[2]}.${claude[3]}` : claude[2]}`;
  const gpt = /^gpt-([\d.]+o?)(?:-(.+))?$/.exec(id);
  if (gpt?.[1]) return [`GPT-${gpt[1]}`, ...(gpt[2] ? gpt[2].split("-").map(word) : [])].join(" ");
  return id.split(/[-_:]/).filter(Boolean).map(word).join(" ");
}

function word(part: string): string {
  return NAME_WORDS[part.toLowerCase()] ?? (/^\d/.test(part) ? part : capitalize(part));
}

function capitalize(part: string): string {
  return part.charAt(0).toUpperCase() + part.slice(1);
}
