const FIELD_LINE =
  /^(\s*-\s*(?:textbox|searchbox|combobox|spinbutton)(?:\s+"(?:[^"\\]|\\.)*")?\s*\[[^\]]*\]:\s*)(\S.*)$/u;
const TEXT_LINE = /^(\s*-\s*StaticText\s+)("(?:[^"\\]|\\.)*")(\s*)$/u;
const MAX_VALUES = 200;

export const HIDDEN_VALUE = "(entered by the person)";

export const FIELD_VALUES_SCRIPT = `JSON.stringify([...document.querySelectorAll("input, textarea")]
  .filter((field) => !["hidden", "password", "checkbox", "radio", "button", "submit", "reset", "image"].includes(field.type))
  .map((field) => field.value)
  .filter((value) => typeof value === "string" && value.trim() !== "")
  .slice(0, ${MAX_VALUES}))`;

export function fieldValues(raw: string | null): string[] {
  if (raw === null) return [];
  try {
    const values: unknown = JSON.parse(raw);
    return Array.isArray(values)
      ? values.filter((value): value is string => typeof value === "string")
      : [];
  } catch {
    return [];
  }
}

export function snapshotValues(text: string): string[] {
  return text.split("\n").flatMap((line) => FIELD_LINE.exec(line)?.[2]?.trim() ?? []);
}

function unquoted(text: string): string {
  try {
    return String(JSON.parse(text));
  } catch {
    return text.slice(1, -1);
  }
}

export function hideValues(text: string, values: ReadonlySet<string>): string {
  if (values.size === 0) return text;
  const lines = new Set([...values].flatMap((value) => value.split(/\r?\n/u)).map((v) => v.trim()));
  lines.delete("");
  return text
    .split("\n")
    .map((line) => {
      const field = FIELD_LINE.exec(line);
      if (field && lines.has((field[2] as string).trim())) return `${field[1]}${HIDDEN_VALUE}`;
      const shown = TEXT_LINE.exec(line);
      if (shown && lines.has(unquoted(shown[2] as string).trim()))
        return `${shown[1]}"${HIDDEN_VALUE}"${shown[3]}`;
      return lines.has(line.trim()) ? HIDDEN_VALUE : line;
    })
    .join("\n");
}
