import type { TakeoverInput } from "@shared/device/takeover.ts";
import type { FieldValue } from "./private-values.ts";

const MAX_TEXTS = 200;

export interface TypedText {
  note(input: TakeoverInput): void;
  values(): FieldValue[];
}

type Reading = readonly FieldValue[];

function edits(input: TakeoverInput): boolean {
  return (
    input.type === "text" ||
    (input.type === "key" && (input.key === "Backspace" || input.key === "Delete"))
  );
}

function keepsField(input: TakeoverInput): boolean {
  return input.type === "wheel" || (input.type === "pointer" && input.action !== "down");
}

export function createTypedText(read: () => Promise<Reading | null>): TypedText {
  const typed: string[] = [];
  const known = new Map<string, boolean>();
  let current: string[] = [];
  let latest: Reading = [];
  let field = 0;
  let wanted = false;
  let reading = false;

  const keep = (values: Reading) => {
    for (const { value, secret } of values) {
      const line = value.trim();
      const before = known.get(line) === true;
      known.delete(line);
      known.set(line, before || secret);
    }
  };
  const flush = () => {
    const text = current.join("").trim();
    current = [];
    if (text.length > 0) typed.push(text);
    keep(latest);
    latest = [];
    field += 1;
  };
  const readAgain = async () => {
    wanted = true;
    if (reading) return;
    reading = true;
    while (wanted) {
      wanted = false;
      const started = field;
      const values = await read().catch(() => null);
      if (values === null) continue;
      if (started === field) latest = values;
      else keep(values);
    }
    reading = false;
  };

  return {
    note(input) {
      if (edits(input)) {
        if (input.type === "text") current.push(...input.text);
        else if (input.type === "key" && input.key === "Backspace") current.pop();
        readAgain().catch(() => undefined);
      } else if (!keepsField(input)) flush();
    },
    values() {
      flush();
      const seen = [...known].map(([value, secret]) => ({ value, secret }));
      const unseen = [...new Set(typed)].flatMap((value) =>
        known.has(value) ? [] : [{ value, secret: true }],
      );
      return [...seen.slice(-MAX_TEXTS), ...unseen.slice(-MAX_TEXTS)];
    },
  };
}
