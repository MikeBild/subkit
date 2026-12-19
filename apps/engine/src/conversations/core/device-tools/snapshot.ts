import { HIDDEN_VALUE, holdsHiddenValue } from "@shared/device/hidden-value.ts";

export interface ElementFacts {
  readonly role: string | null;
  readonly name: string | null;
  readonly href?: string | null;
  readonly container?: string;
}

export interface PageSnapshot {
  readonly origin: string | null;
  readonly text: string;
  readonly refs: Readonly<Record<string, ElementFacts>>;
}

export interface WindowSnapshot {
  readonly snapshot_id: string;
  readonly window_id: string;
  readonly state_hash: string | null;
  readonly app: string | null;
  readonly tree: unknown;
  readonly refs: Readonly<Record<string, ElementFacts>>;
}

type Bag = Record<string, unknown>;

export function bag(value: unknown): Bag {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Bag) : {};
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

const REF_LINE =
  /^(\s*)-\s+([A-Za-z]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\[(?:(?!url=|ref=)[^\],\s][^\],]*,\s*)*ref=(e[0-9]+)(?=[\],])/u;
const URL_ATTRIBUTE = /^(?:,\s*(?!url=)[^\],\s][^\],]*)*,\s*url=(\S+)\]\s*:?\s*$/u;
const URL_LINE =
  /^(\s*)-\s*\/url:\s*(\S+|\S.*\(entered by the person\).*|\(entered by the person\).*)\s*$/u;

export function browserRefKey(ref: string): string {
  return ref.startsWith("@") ? ref.slice(1) : ref;
}

const NODE_LINE = /^(\s*)-\s+([A-Za-z]+)(?:\s+"((?:[^"\\]|\\.)*)")?/u;
const CONSENT_SECTIONS: ReadonlySet<string> = new Set(["dialog", "alertdialog", "region", "form"]);
const SECTION_MAX_CHARS = 6_000;
const FIELD_VALUE =
  /^[^\S\n]*-[^\S\n]*[A-Za-z]+(?:[^\S\n]+"(?:[^"\\]|\\.)*")?\s*\[[^\]]*\]:\s*\S/mu;
const LINE_LIKE_TEXT =
  /^[^\S\n]*-[^\S\n]*StaticText[^\S\n]+"(?:(?:[^"\\]|\\.)*\\[nr])?(?:\s|\\[tfrv]|\\u[0-9a-f]{4})*-/imu;

interface Frame {
  readonly indent: number;
  readonly role: string;
  readonly section: { text: string } | null;
}

function mayHoldForgedLines(text: string): boolean {
  return FIELD_VALUE.test(text) && LINE_LIKE_TEXT.test(text);
}

function addressIn(attributes: string): string | null {
  return holdsHiddenValue(attributes)
    ? HIDDEN_VALUE
    : (URL_ATTRIBUTE.exec(attributes)?.[1] ?? null);
}

function enterNode(frames: Frame[], line: string): void {
  const node = NODE_LINE.exec(line);
  if (!node) return;
  const indent = (node[1] as string).length;
  const role = node[2] as string;
  const name = node[3] ?? "";
  while (frames.length > 1 && (frames.at(-1) as Frame).indent >= indent) frames.pop();
  const section = CONSENT_SECTIONS.has(role) ? { text: "" } : null;
  frames.push({ indent, role, section });
  if (name.length > 0)
    for (const frame of frames)
      if (frame.section) frame.section.text = `${frame.section.text} ${name}`.trim();
}

function sectionText(sections: readonly { readonly text: string }[]): string | null {
  const text = sections[0]?.text ?? "";
  return text.length === 0 || text.length > SECTION_MAX_CHARS ? null : text;
}

function refsFromText(text: string): Record<string, ElementFacts> {
  const refs: Record<string, ElementFacts> = {};
  const sections = new Map<string, readonly { text: string }[]>();
  const repeated = new Set<string>();
  const frames: Frame[] = [{ indent: -1, role: "", section: null }];
  let last: { ref: string; indent: number } | null = null;
  for (const line of text.split("\n")) {
    enterNode(frames, line);
    const found = REF_LINE.exec(line);
    if (found) {
      const ref = found[4] as string;
      last = { ref, indent: (found[1] as string).length };
      if (ref in refs) {
        repeated.add(ref);
        continue;
      }
      refs[ref] = {
        role: found[2] as string,
        name: str(found[3]),
        href: addressIn(line.slice(found[0].length)),
      };
      sections.set(
        ref,
        frames.slice(0, -1).flatMap((frame) => (frame.section ? [frame.section] : [])),
      );
      continue;
    }
    const url = URL_LINE.exec(line);
    if (url && last && (url[1] as string).length > last.indent)
      refs[last.ref] = {
        ...(refs[last.ref] as ElementFacts),
        href: holdsHiddenValue(line) ? HIDDEN_VALUE : (url[2] as string),
      };
  }
  const forged = mayHoldForgedLines(text);
  for (const [ref, facts] of Object.entries(refs)) {
    if (repeated.has(ref)) {
      refs[ref] = { ...facts, name: null, href: null };
      continue;
    }
    const container = forged ? null : sectionText(sections.get(ref) ?? []);
    if (container !== null) refs[ref] = { ...facts, container };
  }
  return refs;
}

export function parseBrowserSnapshot(output: unknown): PageSnapshot {
  const top = bag(output);
  const data = typeof top.snapshot === "string" ? { snapshot: top.snapshot } : bag(top.snapshot);
  const text = typeof data.snapshot === "string" ? data.snapshot : "";
  const refs = refsFromText(text);
  for (const [key, value] of Object.entries(bag(data.refs))) {
    const facts = bag(value);
    const known = refs[browserRefKey(key)];
    refs[browserRefKey(key)] = {
      role: str(facts.role) ?? known?.role ?? null,
      name: str(facts.name) ?? known?.name ?? null,
      href: str(facts.href) ?? str(facts.url) ?? known?.href ?? null,
      ...(known?.container === undefined ? {} : { container: known.container }),
    };
  }
  return { origin: str(bag(top.step).origin), text, refs };
}

export interface PageMeta {
  readonly url: string | null;
  readonly title: string | null;
  readonly new_tab: boolean;
  readonly blocked: string | null;
}

export function pageMeta(output: unknown): PageMeta {
  const top = bag(output);
  return {
    url: str(top.url) ?? str(bag(top.snapshot).origin),
    title: str(top.title),
    new_tab: top.new_tab === true,
    blocked: str(top.blocked),
  };
}

export function carriesPage(output: unknown): boolean {
  return parseBrowserSnapshot(output).text.length > 0;
}

function collect(node: unknown, into: Record<string, ElementFacts>, depth: number): void {
  if (depth > 200) return;
  const current = bag(node);
  const ref = str(current.ref);
  if (ref !== null) into[ref] = { role: str(current.role), name: str(current.name) };
  const children = current.children;
  if (Array.isArray(children)) for (const child of children) collect(child, into, depth + 1);
}

export function parseWindowSnapshot(output: unknown): WindowSnapshot | null {
  const top = bag(output);
  const snapshot_id = str(top.snapshot_id);
  const window_id = str(bag(top.window).id);
  if (snapshot_id === null || window_id === null) return null;
  const refs: Record<string, ElementFacts> = {};
  collect(top.tree, refs, 0);
  return {
    snapshot_id,
    window_id,
    state_hash: str(top.state_hash),
    app: str(top.app),
    tree: top.tree ?? null,
    refs,
  };
}

export function windowAfter(output: unknown): WindowSnapshot | null {
  return parseWindowSnapshot(bag(output).after);
}

export function computerRefSnapshot(ref: string): string | null {
  const match = /^@s([a-z0-9]+):e[0-9]+$/u.exec(ref);
  return match ? (match[1] as string) : null;
}

export interface LatestDeviceCall {
  readonly tool: string;
  readonly snapshot_id: string | null;
}

export type Freshness<T extends LatestDeviceCall> =
  | { readonly fresh: true; readonly snapshot: T }
  | { readonly fresh: false; readonly reason: "no_snapshot" | "snapshot_used" | "other_snapshot" };

export function refFreshness<T extends LatestDeviceCall>(
  latest: T | null,
  requested: string | null,
): Freshness<T> {
  if (latest === null) return { fresh: false, reason: "no_snapshot" };
  if (latest.snapshot_id === null) return { fresh: false, reason: "snapshot_used" };
  if (requested !== latest.snapshot_id) return { fresh: false, reason: "other_snapshot" };
  return { fresh: true, snapshot: latest };
}
