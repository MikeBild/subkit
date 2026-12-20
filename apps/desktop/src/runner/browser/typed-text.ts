import type { TakeoverInput, TakeoverKey } from "@shared/device/takeover.ts";
import type { FocusedField } from "./field-kind.ts";
import type { FieldValue } from "./private-values.ts";

const MAX_TEXTS = 200;
const MAX_UNCHECKED = 3;
const MIN_BOXES = 4;
const CODE_LENGTHS = [4, 5, 6, 7, 8];

export interface TypedText {
  note(input: TakeoverInput): void;
  values(): FieldValue[];
}

interface Line {
  text: string[];
  cursor: number;
  anchor: number;
  checked: number;
  field: FocusedField | null;
}

const lineOf = (text: string[] = [], field: FocusedField | null = null): Line => ({
  text,
  cursor: text.length,
  anchor: text.length,
  checked: field === null ? 0 : text.length,
  field,
});

function replaceSelection(line: Line, added: readonly string[]): void {
  const from = Math.min(line.cursor, line.anchor);
  line.text.splice(from, Math.abs(line.cursor - line.anchor), ...added);
  line.cursor = from + added.length;
  line.anchor = line.cursor;
}

function erase(line: Line, step: -1 | 1): void {
  if (line.cursor === line.anchor)
    line.anchor = Math.min(line.text.length, Math.max(0, line.cursor + step));
  replaceSelection(line, []);
}

function moved(line: Line, key: TakeoverKey, extends_selection: boolean): number | null {
  const selected = line.cursor !== line.anchor && !extends_selection;
  if (key === "ArrowLeft")
    return selected ? Math.min(line.cursor, line.anchor) : Math.max(0, line.cursor - 1);
  if (key === "ArrowRight")
    return selected
      ? Math.max(line.cursor, line.anchor)
      : Math.min(line.text.length, line.cursor + 1);
  if (key === "Home") return 0;
  return key === "End" ? line.text.length : null;
}

function keepsField(input: TakeoverInput): boolean {
  return input.type === "wheel" || (input.type === "pointer" && input.action !== "down");
}

export function createTypedText(focused: () => Promise<FocusedField | null>): TypedText {
  const known = new Map<string, boolean>();
  let line = lineOf();
  let whole = lineOf();
  let holdsSecret = false;
  let splits = 0;
  let edits = 0;
  let asking = false;

  const keep = (text: readonly string[], secret: boolean) => {
    const value = text.join("").trim();
    if (value.length === 0) return;
    holdsSecret ||= secret;
    const before = known.get(value) === true;
    known.delete(value);
    known.set(value, before || secret);
  };
  const keepWhole = (text: readonly string[]) => {
    keep(
      text.filter((character) => !/[\s-]/u.test(character)),
      holdsSecret,
    );
    keep(text, holdsSecret);
  };
  const flush = () => {
    const unchecked = line.text.length - line.checked;
    keep(line.text, line.field?.secret !== false || unchecked > MAX_UNCHECKED);
    if (whole.text.length > line.text.length) keepWhole(whole.text);
    if (splits >= MIN_BOXES)
      for (const size of CODE_LENGTHS) keep(whole.text.slice(-size), holdsSecret);
    line = lineOf();
    whole = lineOf();
    holdsSecret = false;
    splits = 0;
  };
  const follow = (field: FocusedField, settled: boolean) => {
    const before = line.field;
    const { text, checked } = line;
    const extra = text.length - field.length;
    const measured = settled && field.length >= 0 && extra >= 0;
    if (before !== null && before.place !== field.place) {
      const cut = measured && extra >= checked ? extra : checked;
      keep(text.slice(0, cut), before.secret);
      if (cut !== checked) keep(text.slice(0, checked), before.secret);
      line = lineOf(text.slice(cut), field);
      splits += 1;
    } else if (measured && extra > 0) {
      keep(text, field.secret);
      keep(text.slice(0, field.length), field.secret);
      line = lineOf(text.slice(extra), field);
      splits += 1;
    } else {
      line.field = field;
      line.checked = text.length;
    }
  };
  const ask = async () => {
    if (asking) return;
    asking = true;
    let seen = -1;
    while (seen !== edits) {
      seen = edits;
      const asked = line;
      const field = await focused().catch(() => null);
      if (field !== null && asked === line) follow(field, seen === edits);
    }
    asking = false;
  };
  const edited = () => {
    edits += 1;
    ask().catch(() => undefined);
  };

  return {
    note(input) {
      if (input.type === "text") {
        for (const part of [line, whole]) replaceSelection(part, [...input.text]);
        return edited();
      }
      if (input.type !== "key") {
        if (!keepsField(input)) flush();
        return;
      }
      if (input.key === "Backspace" || input.key === "Delete") {
        for (const part of [line, whole]) erase(part, input.key === "Backspace" ? -1 : 1);
        line.checked = Math.min(line.checked, line.text.length);
        return edited();
      }
      for (const part of [line, whole]) {
        const cursor = moved(part, input.key, input.shift);
        if (cursor === null) return flush();
        part.cursor = cursor;
        if (!input.shift) part.anchor = cursor;
      }
    },
    values() {
      flush();
      return [...known].slice(-MAX_TEXTS).map(([value, secret]) => ({ value, secret }));
    },
  };
}
