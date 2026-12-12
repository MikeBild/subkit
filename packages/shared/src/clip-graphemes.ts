const ELLIPSIS = "…";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (part) => part.segment);
}

export function clipGraphemes(text: string, max: number): string {
  if (max <= 0) return "";
  const parts = graphemes(text);
  if (parts.length <= max) return text;
  return `${parts.slice(0, max - 1).join("")}${ELLIPSIS}`;
}
