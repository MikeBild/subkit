import type { AiConnectionKind, AiModelRole } from "./llm-providers.ts";

const NON_CHAT_PATTERNS: readonly RegExp[] = [
  /embed/i,
  /(^|[-_/])tts([-_]|$)/i,
  /whisper/i,
  /transcrib/i,
  /dall-?e/i,
  /(^|[-_/])image([-_]|$)/i,
  /imagen/i,
  /(^|[-_/])veo([-_]|$)/i,
  /sora/i,
  /moderation/i,
  /realtime/i,
  /(^|[-_/])audio([-_]|$)/i,
  /(^|[-_/])search([-_]|$)/i,
  /computer-use/i,
  /(^|[-_/])live([-_]|$)/i,
  /(^|[-_/])aqa$/i,
  /babbage|davinci|curie|ada-\d/i,
  /instruct/i,
  /^ft:/i,
  /gpt-3\.5/i,
  /rerank/i,
  /guard/i,
];

const EMBEDDING_MODEL = /embed/i;
const TRANSCRIPTION_MODEL = /whisper|transcrib|(^|[-_/])(stt|asr)([-_]|$)|speech-to-text/i;
const KNOWN_CHAT_FAMILY =
  /(^|[/])(claude|gpt-[0-9]|gpt-oss|gemini-[0-9]|o[134]-|o[134]$|chatgpt|mistral-(large|medium|small)|llama-?[0-9])/i;
const NO_EMBEDDINGS: ReadonlySet<AiConnectionKind> = new Set(["anthropic", "anthropic_compatible"]);
const NO_TRANSCRIPTION: ReadonlySet<AiConnectionKind> = new Set([
  "anthropic",
  "anthropic_compatible",
  "ollama",
]);
const NAMED_BY_CATALOG: ReadonlySet<AiConnectionKind> = new Set(["openai", "gemini"]);

export type ModelCapability = "chat" | "embeddings" | "transcription";

export function isChatModelId(model: string): boolean {
  const id = model.trim();
  if (!id) return false;
  return !NON_CHAT_PATTERNS.some((pattern) => pattern.test(id));
}

export function roleCapability(role: AiModelRole): ModelCapability {
  switch (role) {
    case "embeddings":
      return "embeddings";
    case "transcription":
      return "transcription";
    case "chat":
    case "authoring":
    case "judge":
    case "background":
    case "summarize":
    case "pilot":
      return "chat";
    default: {
      const unreachable: never = role;
      return unreachable;
    }
  }
}

function fitsEmbeddings(kind: AiConnectionKind, id: string): boolean {
  if (NO_EMBEDDINGS.has(kind)) return false;
  if (EMBEDDING_MODEL.test(id)) return true;
  return (
    !NAMED_BY_CATALOG.has(kind) && !KNOWN_CHAT_FAMILY.test(id) && !TRANSCRIPTION_MODEL.test(id)
  );
}

function fitsTranscription(kind: AiConnectionKind, id: string): boolean {
  if (NO_TRANSCRIPTION.has(kind) || EMBEDDING_MODEL.test(id)) return false;
  if (TRANSCRIPTION_MODEL.test(id)) return true;
  if (kind === "gemini") return isChatModelId(id);
  return !NAMED_BY_CATALOG.has(kind) && !KNOWN_CHAT_FAMILY.test(id);
}

export function modelFitsRole(role: AiModelRole, kind: AiConnectionKind, model: string): boolean {
  const id = model.trim();
  if (!id) return false;
  switch (roleCapability(role)) {
    case "embeddings":
      return fitsEmbeddings(kind, id);
    case "transcription":
      return fitsTranscription(kind, id);
    case "chat":
      return isChatModelId(id);
  }
}
