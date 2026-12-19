import type { TakeoverInput } from "@shared/device/takeover.ts";

const MAX_TEXTS = 200;

export interface TypedText {
  note(input: TakeoverInput): void;
  texts(): string[];
}

export function createTypedText(): TypedText {
  const texts = new Set<string>();
  let current: string[] = [];
  const flush = () => {
    const text = current.join("").trim();
    current = [];
    if (text.length > 0 && texts.size < MAX_TEXTS) texts.add(text);
  };
  return {
    note(input) {
      if (input.type === "text") current.push(...input.text);
      else if (input.type === "key" && input.key === "Backspace") current.pop();
      else if (input.type !== "wheel" && !(input.type === "pointer" && input.action !== "down"))
        flush();
    },
    texts() {
      flush();
      return [...texts];
    },
  };
}
