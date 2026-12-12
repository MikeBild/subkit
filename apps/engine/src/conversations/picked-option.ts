import { clipGraphemes } from "@shared/clip-graphemes.ts";

export const PICKED_OPTION_MAX = 400;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function pickedOptionText(options: unknown, value: string): string | null {
  if (!Array.isArray(options)) return null;
  for (const option of options) {
    if (option === value) return clipGraphemes(value, PICKED_OPTION_MAX);
    const entry = record(option);
    if (entry?.value !== value || typeof entry.label !== "string") continue;
    const description =
      typeof entry.description === "string" && entry.description.trim()
        ? entry.description.trim()
        : null;
    return clipGraphemes(
      description ? `${entry.label} · ${description}` : entry.label,
      PICKED_OPTION_MAX,
    );
  }
  return null;
}

export function pickedOptionsText(options: unknown, values: readonly string[]): string | null {
  const texts = values
    .filter((value) => value.length > 0)
    .map((value) => pickedOptionText(options, value) ?? clipGraphemes(value, PICKED_OPTION_MAX));
  return texts.length > 0 ? texts.join("; ") : null;
}

export function pickedChoiceLabel(input: unknown, output: unknown): string | null {
  const value = record(output)?.value;
  return typeof value === "string" ? pickedOptionText(record(input)?.options, value) : null;
}
