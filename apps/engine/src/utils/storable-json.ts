const NUL = "\u0000";
const REPLACEMENT = "\uFFFD";

export function storableText(text: string): string {
  return text.replaceAll(NUL, REPLACEMENT).toWellFormed();
}

export function storableJson<T>(value: T): T {
  return replaceIn(value) as T;
}

function replaceIn(value: unknown): unknown {
  if (typeof value === "string") return storableText(value);
  if (value === null || typeof value !== "object") return value;
  if (typeof (value as { toJSON?: unknown }).toJSON === "function") return value;
  if (Array.isArray(value)) {
    const items = value.map(replaceIn);
    return items.some((item, index) => item !== value[index]) ? items : value;
  }
  let changed = false;
  const entries = Object.entries(value).map(([key, inner]) => {
    const storedKey = storableText(key);
    const stored = replaceIn(inner);
    if (storedKey !== key || stored !== inner) changed = true;
    return [storedKey, stored] as const;
  });
  return changed ? Object.fromEntries(entries) : value;
}

export function textHead(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}
