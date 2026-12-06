export const PLACEHOLDER_CHAR_PX = 7.2;
const MIN_NAME = 6;

export interface PlaceholderSubject {
  name: string;
  text: (name: string) => string;
}

export function placeholderChars(widthPx: number): number | null {
  return widthPx > 0 ? Math.floor(widthPx / PLACEHOLDER_CHAR_PX) : null;
}

export function fitPlaceholder(input: {
  subject: PlaceholderSubject | null;
  fallbacks: readonly string[];
  chars: number | null;
}): string {
  const { subject, fallbacks, chars } = input;
  const last = fallbacks.at(-1) ?? "";
  const fits = (text: string) => chars === null || text.length <= chars;
  if (subject) {
    const name = subject.name.trim();
    const full = subject.text(name);
    if (fits(full)) return full;
    if (chars !== null) {
      const room = chars - (full.length - name.length) - 1;
      if (room >= MIN_NAME) return subject.text(`${name.slice(0, room).trimEnd()}…`);
    }
  }
  return fallbacks.find(fits) ?? last;
}
