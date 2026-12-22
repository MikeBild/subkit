export const READ_BUDGET_CHARS = 40_000;
export const ACTION_BUDGET_CHARS = 10_000;
const LINK_MAX_CHARS = 160;

export interface TextWindow {
  readonly text: string;
  readonly offset: number;
  readonly next_offset: number | null;
  readonly total: number;
}

function cutAt(text: string, start: number, budget: number): number {
  const limit = start + budget;
  if (limit >= text.length) return text.length;
  const line = text.lastIndexOf("\n", limit - 1);
  if (line >= start) return line + 1;
  const code = text.charCodeAt(limit - 1);
  return code >= 0xd800 && code <= 0xdbff && limit - 1 > start ? limit - 1 : limit;
}

export function textWindow(text: string, offset: number, budget: number): TextWindow {
  const start = Math.min(Math.max(0, Math.trunc(offset)), text.length);
  const end = cutAt(text, start, budget);
  return {
    text: text.slice(start, end),
    offset: start,
    next_offset: end < text.length ? end : null,
    total: text.length,
  };
}

const NOISE_LINE = /^\s*-\s*(?:ListMarker\b.*|(?:generic|none|presentation|paragraph)\s*:?)$/u;
const URL_ATTRIBUTE = /,?\s*url=(\S+)\](\s*:?)$/u;

function shownLink(url: string, page_url: string | null): string | null {
  const link = URL.canParse(url) ? new URL(url) : null;
  const page = page_url !== null && URL.canParse(page_url) ? new URL(page_url) : null;
  const shown =
    link !== null && page !== null && link.origin === page.origin
      ? `${link.pathname}${link.search}${link.hash}`
      : url;
  return shown.length <= LINK_MAX_CHARS ? shown : null;
}

export function readablePage(text: string, page_url: string | null): string {
  return text
    .split("\n")
    .filter((line) => !NOISE_LINE.test(line))
    .map((line) => {
      const found = URL_ATTRIBUTE.exec(line);
      if (!found) return line;
      const link = shownLink(found[1] as string, page_url);
      const head = line.slice(0, found.index);
      return `${head}${link === null ? "" : `, url=${link}`}]${found[2]}`;
    })
    .join("\n");
}

export interface PageChange {
  readonly added: string;
  readonly added_lines: number;
  readonly removed_lines: number;
}

export function pageChange(before: string, after: string): PageChange {
  const left = new Map<string, number>();
  for (const line of before.split("\n")) left.set(line, (left.get(line) ?? 0) + 1);
  const added: string[] = [];
  for (const line of after.split("\n")) {
    const count = left.get(line) ?? 0;
    if (count > 0) left.set(line, count - 1);
    else added.push(line);
  }
  const removed = [...left.values()].reduce((sum, count) => sum + count, 0);
  return { added: added.join("\n"), added_lines: added.length, removed_lines: removed };
}

type Bag = Record<string, unknown>;

export function readableTree(tree: unknown, depth = 0): string {
  if (tree === null || typeof tree !== "object" || Array.isArray(tree)) return JSON.stringify(tree);
  const { children, ...own } = tree as Bag;
  const line = `${"  ".repeat(Math.min(depth, 40))}${JSON.stringify(own)}`;
  if (!Array.isArray(children) || children.length === 0 || depth > 200) return line;
  return [line, ...children.map((child) => readableTree(child, depth + 1))].join("\n");
}
