interface CharSet {
  readonly ascii: ReadonlySet<number>;
  readonly other: boolean;
}

type Node =
  | { readonly type: "chars"; readonly set: CharSet }
  | { readonly type: "assert"; readonly body: readonly Node[][] }
  | { readonly type: "group"; readonly alts: readonly Node[][] }
  | { readonly type: "quant"; readonly node: Node; readonly min: number; readonly max: number };

export type DialectCheck =
  | { readonly ok: true; readonly regex: RegExp }
  | { readonly ok: false; readonly reason: string };

const MAX_PATTERN = 256;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const ASCII = range(0, 127);
const DIGIT = new Set(range(48, 57));
const WORD = new Set([...range(48, 57), ...range(65, 90), ...range(97, 122), 95]);
const SPACE = new Set([9, 10, 11, 12, 13, 32]);
const set = (ascii: Iterable<number>, other = false): CharSet => ({ ascii: new Set(ascii), other });
const negate = (s: CharSet): CharSet =>
  set(
    ASCII.filter((c) => !s.ascii.has(c)),
    !s.other,
  );
const union = (a: CharSet, b: CharSet): CharSet =>
  set([...a.ascii, ...b.ascii], a.other || b.other);
const overlaps = (a: CharSet, b: CharSet) =>
  (a.other && b.other) || [...a.ascii].some((c) => b.ascii.has(c));
const single = (code: number): CharSet => (code < 128 ? set([code]) : set([], true));
const DOT = set(
  ASCII.filter((c) => c !== 10 && c !== 13),
  true,
);
const SYNTAX = new Set([..."^$\\.*+?()[]{}|/-"].map((c) => c.codePointAt(0) ?? 0));

class DialectError extends Error {}

class Parser {
  private at = 0;
  constructor(private readonly src: readonly string[]) {}

  private peek(offset = 0): string | undefined {
    return this.src[this.at + offset];
  }

  private take(): string {
    const ch = this.src[this.at];
    if (ch === undefined) throw new DialectError("unexpected end");
    this.at += 1;
    return ch;
  }

  parse(): Node[][] {
    const alts = this.alternation();
    if (this.at < this.src.length) throw new DialectError("unbalanced )");
    return alts;
  }

  private alternation(): Node[][] {
    const alts: Node[][] = [this.sequence()];
    while (this.peek() === "|") {
      this.take();
      alts.push(this.sequence());
    }
    return alts;
  }

  private sequence(): Node[] {
    const nodes: Node[] = [];
    while (this.peek() !== undefined && this.peek() !== "|" && this.peek() !== ")") {
      nodes.push(this.quantified(this.atom()));
    }
    return nodes;
  }

  private hex(count: number): number {
    let digits = "";
    for (let i = 0; i < count; i += 1) digits += this.take();
    if (!/^[0-9a-fA-F]+$/.test(digits)) throw new DialectError("bad hex escape");
    return Number.parseInt(digits, 16);
  }

  private escape(inClass: boolean): CharSet | "assert" {
    const ch = this.take();
    switch (ch) {
      case "d":
        return set(DIGIT);
      case "D":
        return negate(set(DIGIT));
      case "w":
        return set(WORD);
      case "W":
        return negate(set(WORD));
      case "s":
        return set(SPACE, true);
      case "S":
        return negate(set(SPACE, true));
      case "b":
      case "B":
        if (inClass) throw new DialectError("\\b in class");
        return "assert";
      case "t":
        return single(9);
      case "n":
        return single(10);
      case "v":
        return single(11);
      case "f":
        return single(12);
      case "r":
        return single(13);
      case "0":
        if (/[0-9]/.test(this.peek() ?? "")) throw new DialectError("octal escape");
        return single(0);
      case "x":
        return single(this.hex(2));
      case "u":
        if (this.peek() === "{") {
          this.take();
          let digits = "";
          while (this.peek() !== "}") digits += this.take();
          this.take();
          if (!/^[0-9a-fA-F]{1,6}$/.test(digits)) throw new DialectError("bad code point");
          return single(Number.parseInt(digits, 16));
        }
        return single(this.hex(4));
      default: {
        const code = ch.codePointAt(0) ?? 0;
        if (SYNTAX.has(code)) return single(code);
        throw new DialectError(`escape \\${ch} is not allowed`);
      }
    }
  }

  private charClass(): CharSet {
    const negated = this.peek() === "^";
    if (negated) this.take();
    let acc = set([]);
    let first = true;
    while (this.peek() !== "]" || first) {
      first = false;
      const ch = this.take();
      let low: CharSet;
      let lowCode: number | null = null;
      if (ch === "\\") {
        const escaped = this.escape(true);
        if (escaped === "assert") throw new DialectError("assertion in class");
        low = escaped;
        if (escaped.ascii.size === 1 && !escaped.other) lowCode = [...escaped.ascii][0] ?? null;
      } else {
        lowCode = ch.codePointAt(0) ?? 0;
        low = single(lowCode);
      }
      if (this.peek() === "-" && this.peek(1) !== "]" && this.peek(1) !== undefined) {
        this.take();
        const highCh = this.take();
        const highCode = highCh === "\\" ? null : (highCh.codePointAt(0) ?? 0);
        if (lowCode === null || highCode === null || highCode < lowCode)
          throw new DialectError("bad class range");
        acc = union(acc, set(range(lowCode, Math.min(highCode, 127)), highCode > 127));
      } else {
        acc = union(acc, low);
      }
    }
    this.take();
    return negated ? negate(acc) : acc;
  }

  private atom(): Node {
    const ch = this.take();
    if (ch === "(") {
      let kind: "group" | "assert" = "group";
      if (this.peek() === "?") {
        this.take();
        const mark = this.take();
        if (mark === "=" || mark === "!") kind = "assert";
        else if (mark !== ":")
          throw new DialectError("lookbehind, named groups and flags are not allowed");
      }
      const alts = this.alternation();
      if (this.take() !== ")") throw new DialectError("unclosed group");
      return kind === "assert" ? { type: "assert", body: alts } : { type: "group", alts };
    }
    if (ch === "[") return { type: "chars", set: this.charClass() };
    if (ch === ".") return { type: "chars", set: DOT };
    if (ch === "^" || ch === "$") return { type: "assert", body: [] };
    if (ch === "\\") {
      const escaped = this.escape(false);
      return escaped === "assert" ? { type: "assert", body: [] } : { type: "chars", set: escaped };
    }
    if ("*+?{}])".includes(ch)) throw new DialectError(`unexpected ${ch}`);
    return { type: "chars", set: single(ch.codePointAt(0) ?? 0) };
  }

  private quantified(node: Node): Node {
    const ch = this.peek();
    let min: number;
    let max: number;
    if (ch === "*") [min, max] = [0, Number.POSITIVE_INFINITY];
    else if (ch === "+") [min, max] = [1, Number.POSITIVE_INFINITY];
    else if (ch === "?") [min, max] = [0, 1];
    else if (ch === "{") {
      let body = "";
      let offset = 1;
      while (this.peek(offset) !== "}" && this.peek(offset) !== undefined) {
        body += this.peek(offset);
        offset += 1;
      }
      const match = /^(\d+)(,(\d*))?$/.exec(body);
      if (!match) throw new DialectError("bad counted quantifier");
      this.at += offset;
      min = Number(match[1]);
      max = match[2] === undefined ? min : match[3] ? Number(match[3]) : Number.POSITIVE_INFINITY;
    } else return node;
    this.take();
    if (this.peek() === "?") this.take();
    if (node.type === "assert") throw new DialectError("quantified assertion");
    return { type: "quant", node, min, max };
  }
}

const unwrap = (node: Node): Node =>
  node.type === "group" && node.alts.length === 1 && node.alts[0]?.length === 1 && node.alts[0][0]
    ? unwrap(node.alts[0][0])
    : node;

function chars(node: Node): CharSet {
  switch (node.type) {
    case "chars":
      return node.set;
    case "assert":
      return set([]);
    case "quant":
      return chars(node.node);
    case "group":
      return node.alts.flat().reduce((acc, child) => union(acc, chars(child)), set([]));
  }
}

function nullable(node: Node): boolean {
  switch (node.type) {
    case "chars":
      return false;
    case "assert":
      return true;
    case "quant":
      return node.min === 0 || nullable(node.node);
    case "group":
      return node.alts.some((alt) => alt.every(nullable));
  }
}

function firstSet(seq: readonly Node[]): CharSet {
  let acc = set([]);
  for (const node of seq) {
    const inner = unwrap(node);
    acc = union(
      acc,
      inner.type === "group" ? inner.alts.map(firstSet).reduce(union, set([])) : chars(inner),
    );
    if (!nullable(node)) break;
  }
  return acc;
}

const unbounded = (node: Node): boolean =>
  node.type === "quant" && node.max === Number.POSITIVE_INFINITY;

function containsUnbounded(node: Node): boolean {
  switch (node.type) {
    case "chars":
      return false;
    case "quant":
      return unbounded(node) || containsUnbounded(node.node);
    case "assert":
      return node.body.flat().some(containsUnbounded);
    case "group":
      return node.alts.flat().some(containsUnbounded);
  }
}

function check(seq: readonly Node[]): string | null {
  let window: CharSet[] = [];
  for (const node of seq) {
    if (node.type === "quant") {
      if (node.max > 1 && containsUnbounded(node.node)) return "nested unbounded quantifier";
      const inner = unwrap(node.node);
      if (unbounded(node) && inner.type === "group" && inner.alts.length > 1) {
        const firsts = inner.alts.map(firstSet);
        for (let i = 0; i < firsts.length; i += 1)
          for (let j = i + 1; j < firsts.length; j += 1) {
            const a = firsts[i];
            const b = firsts[j];
            if (a && b && overlaps(a, b)) return "ambiguous alternation under a quantifier";
          }
      }
    }
    const children = node.type === "quant" ? [node.node] : [node];
    for (const child of children) {
      const nested =
        child.type === "group" ? child.alts : child.type === "assert" ? child.body : [];
      for (const alt of nested) {
        const issue = check(alt);
        if (issue) return issue;
      }
    }
    if (unbounded(node)) {
      const current = chars(node);
      if (window.some((earlier) => overlaps(earlier, current)))
        return "adjacent overlapping unbounded quantifiers";
      window = nullable(node) ? [...window, current] : [current];
    } else if (!nullable(node)) {
      window = [];
    }
  }
  return null;
}

export function checkDialect(pattern: string): DialectCheck {
  const codePoints = Array.from(pattern);
  if (codePoints.length > MAX_PATTERN) return { ok: false, reason: "pattern too long" };
  try {
    const alts = new Parser(codePoints).parse();
    for (const alt of alts) {
      const issue = check(alt);
      if (issue) return { ok: false, reason: issue };
    }
    if (alts.length > 1) {
      const issue = check([{ type: "quant", node: { type: "group", alts }, min: 1, max: 1 }]);
      if (issue) return { ok: false, reason: issue };
    }
    return { ok: true, regex: new RegExp(pattern, "u") };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "invalid pattern" };
  }
}
