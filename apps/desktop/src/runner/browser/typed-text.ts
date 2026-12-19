import type { TakeoverInput, TakeoverKey } from "@shared/device/takeover.ts";
import type { FieldKind } from "./field-kind.ts";
import type { FieldValue } from "./private-values.ts";

const MAX_TEXTS = 200;

export interface TypedText {
  note(input: TakeoverInput): void;
  values(): FieldValue[];
}

interface Line {
  text: string[];
  cursor: number;
  anchor: number;
}

const emptyLine = (): Line => ({ text: [], cursor: 0, anchor: 0 });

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

function moved(line: Line, key: TakeoverKey): number | null {
  if (key === "ArrowLeft") return Math.max(0, line.cursor - 1);
  if (key === "ArrowRight") return Math.min(line.text.length, line.cursor + 1);
  if (key === "Home") return 0;
  return key === "End" ? line.text.length : null;
}

function keepsField(input: TakeoverInput): boolean {
  return input.type === "wheel" || (input.type === "pointer" && input.action !== "down");
}

export function createTypedText(kindOfField: () => Promise<FieldKind | null>): TypedText {
  const known = new Map<string, boolean>();
  let line = emptyLine();
  let field = 0;
  let kind: FieldKind | null = null;
  let asking = false;

  const flush = () => {
    const value = line.text.join("").trim();
    if (value.length > 0) {
      const secret = kind !== "plain" || known.get(value) === true;
      known.delete(value);
      known.set(value, secret);
    }
    line = emptyLine();
    kind = null;
    field += 1;
  };
  const ask = async () => {
    if (asking) return;
    asking = true;
    while (kind === null && line.text.length > 0) {
      const asked = field;
      const answer = await kindOfField().catch(() => null);
      if (asked !== field) continue;
      kind = answer ?? "secret";
    }
    asking = false;
  };

  return {
    note(input) {
      if (input.type === "text") {
        replaceSelection(line, [...input.text]);
        ask().catch(() => undefined);
        return;
      }
      if (input.type !== "key") {
        if (!keepsField(input)) flush();
        return;
      }
      if (input.key === "Backspace") return erase(line, -1);
      if (input.key === "Delete") return erase(line, 1);
      const cursor = moved(line, input.key);
      if (cursor === null) return flush();
      line.cursor = cursor;
      if (!input.shift) line.anchor = cursor;
    },
    values() {
      flush();
      return [...known].slice(-MAX_TEXTS).map(([value, secret]) => ({ value, secret }));
    },
  };
}
