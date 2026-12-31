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

export function textHead(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}
