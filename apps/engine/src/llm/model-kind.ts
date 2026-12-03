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

export function isChatModelId(model: string): boolean {
  const id = model.trim();
  if (!id) return false;
  return !NON_CHAT_PATTERNS.some((pattern) => pattern.test(id));
}

const DATED = /-(?:\d{4}-\d{2}-\d{2}|\d{8})$/;

export function withoutDatedDuplicates(models: readonly string[]): string[] {
  const all = new Set(models);
  return models.filter((model) => !(DATED.test(model) && all.has(model.replace(DATED, ""))));
}
