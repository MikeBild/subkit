import { JSDOM } from "jsdom";
import type { HeldRequest } from "../src/execution/types.ts";
import { inspectReportMessageAlternatives } from "../src/workflows/report-delivery-boundary.ts";
import { projectReportMatches } from "./project-report.ts";

const gmailFixture = "http://demo-api:8080/gmail/v1/users/me/messages/send";

function visibleHtmlText(html: string): string {
  const window = new JSDOM(html).window;
  const { document } = window;
  const hidden = (element: Element) => {
    const style = window.getComputedStyle(element);
    return (
      element.hasAttribute("hidden") ||
      element.getAttribute("aria-hidden")?.toLowerCase() === "true" ||
      style.display === "none" ||
      style.visibility === "hidden" ||
      Number(style.opacity) === 0
    );
  };
  const visit = (node: Node): string => {
    if (node.nodeType === node.TEXT_NODE) {
      return node.textContent ?? "";
    }
    if (node.nodeType !== node.ELEMENT_NODE) return "";
    const element = node as Element;
    if (
      hidden(element) ||
      ["head", "script", "style", "template", "noscript"].includes(element.localName)
    )
      return "";
    if (element.localName === "table") {
      const rows = Array.from((element as HTMLTableElement).rows)
        .filter((row) => !hidden(row) && (!row.parentElement || !hidden(row.parentElement)))
        .map((row) =>
          Array.from(row.cells)
            .filter((cell) => !hidden(cell))
            .map((cell) => Array.from(cell.childNodes).map(visit).join(" ").trim()),
        );
      if (
        rows.length >= 2 &&
        rows[0]?.length &&
        rows.every((row) => row.length === rows[0]?.length) &&
        Array.from((element as HTMLTableElement).rows[0]?.cells ?? []).every(
          (cell) => cell.localName === "th",
        )
      ) {
        const format = (row: string[]) => `| ${row.join(" | ")} |`;
        return [
          "",
          format(rows[0]),
          format(rows[0].map(() => "---")),
          ...rows.slice(1).map(format),
          "",
        ].join("\n");
      }
    }
    const text = Array.from(element.childNodes).map(visit).join(" ");
    if (/^h[1-6]$/.test(element.localName)) return "\n" + text + "\n";
    return text;
  };
  try {
    return visit(document.documentElement);
  } finally {
    window.close();
  }
}

export function inspectHeldMail(
  writes: readonly HeldRequest[],
  expectedRecipient: string,
  reportMatches: (body: string) => boolean = projectReportMatches,
): { recipient_matches: boolean; project_specs_match: boolean } {
  const absent = { recipient_matches: false, project_specs_match: false };
  const write = writes[0];
  if (writes.length !== 1 || write?.method !== "POST" || write.url !== gmailFixture) return absent;
  const mail = inspectReportMessageAlternatives(write.body);
  if (!mail.ok) return absent;
  const reportMatchesParts = mail.alternatives
    ? reportMatches(mail.alternatives.plain) &&
      reportMatches(visibleHtmlText(mail.alternatives.html))
    : mail.boundary.content_type === "text/html"
      ? reportMatches(visibleHtmlText(mail.text))
      : reportMatches(mail.text);
  return {
    recipient_matches: mail.boundary.to === expectedRecipient,
    project_specs_match: reportMatchesParts,
  };
}
