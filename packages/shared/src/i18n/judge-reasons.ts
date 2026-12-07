import type { WorkspaceLanguage } from "../workspace-language.ts";

export type JudgeOutputFormat = "markdown_table" | "csv" | "html" | "bulleted_list" | "json";

export type JudgeShortfall =
  | { kind: "schema"; values: readonly string[] }
  | { kind: "format"; format: JudgeOutputFormat }
  | { kind: "fields"; values: readonly string[] }
  | { kind: "excluded"; values: readonly string[] };

const GERMAN_FORMAT: Record<JudgeOutputFormat, string> = {
  markdown_table: "eine Markdown-Tabelle",
  csv: "CSV",
  html: "HTML",
  bulleted_list: "eine Aufzählung",
  json: "JSON",
};

function german(shortfall: JudgeShortfall): string {
  switch (shortfall.kind) {
    case "schema":
      return `Das Ergebnis passt nicht zum festgelegten Ausgabeschema: ${shortfall.values.join("; ")}`;
    case "format":
      return `Das Ziel verlangt ${GERMAN_FORMAT[shortfall.format]}, die Vorschau liefert aber ein anderes Format.`;
    case "fields":
      return `Das Ziel verlangt ${shortfall.values.join(", ")}, aber ${shortfall.values.length === 1 ? "das fehlt" : "diese Angaben fehlen"} in der Vorschau.`;
    case "excluded":
      return `Das Ziel schließt ${shortfall.values.join(", ")} aus, aber ${shortfall.values.length === 1 ? "dieser Wert steht" : "diese Werte stehen"} in der Vorschau.`;
  }
}

function english(shortfall: JudgeShortfall): string {
  switch (shortfall.kind) {
    case "schema":
      return `The final output does not satisfy the declared output_schema: ${shortfall.values.join("; ")}`;
    case "format":
      return `The goal asks for output as a ${shortfall.format.replace("_", " ")}, but the previewed output is not rendered in that format.`;
    case "fields":
      return `The goal asks for ${shortfall.values.join(", ")}, but ${shortfall.values.length === 1 ? "it is" : "they are"} absent from the previewed output.`;
    case "excluded":
      return `The goal excludes ${shortfall.values.join(", ")}, but ${shortfall.values.length === 1 ? "that value appears" : "those values appear"} in the previewed output.`;
  }
}

export function judgeReason(language: WorkspaceLanguage, shortfall: JudgeShortfall): string {
  return language === "de" ? german(shortfall) : english(shortfall);
}
