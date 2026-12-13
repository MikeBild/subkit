import { describe, expect, test } from "bun:test";
import { validateWorkflowDef } from "./core/validator.ts";
import { REPORT_MODEL_TEXT_RULE, reportModelTextWarnings } from "./report-delivery-lint.ts";
import type { StepDef } from "./types.ts";

function report(contentType: "text/plain" | "multipart/alternative", source: string): StepDef[] {
  return [
    {
      kind: "model",
      id: "write_report",
      prompt: "Summarize the changes.",
      input: "${scope.trigger.data}",
      output_schema: {
        type: "object",
        required: ["markdown"],
        properties: { markdown: { type: "string" } },
      },
    },
    {
      kind: "transform",
      id: "render",
      language: "javascript",
      expression: "return { items: [] };",
    },
    {
      kind: "transform",
      id: "build_mime",
      language: "javascript",
      expression: `return sk.buildMimeMessage({ from: 'a@example.com', to: 'a@example.com', subject: 'Report', text: ${source} });`,
    },
    {
      kind: "request",
      id: "send_report",
      method: "POST",
      url: "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      body: { raw: "${scope.build_mime.data.raw}" },
      report_delivery: {
        kind: "gmail_report",
        to: "a@example.com",
        from: "a@example.com",
        content_type: contentType,
      },
    },
  ] as unknown as StepDef[];
}

describe("reportModelTextWarnings", () => {
  test("warns when model text is mailed as text/plain", () => {
    const warnings = reportModelTextWarnings(
      report("text/plain", "input.scope.write_report.data.markdown"),
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.rule_id).toBe(REPORT_MODEL_TEXT_RULE);
    expect(warnings[0]!.path).toBe("steps.send_report.report_delivery.content_type");
    expect(warnings[0]!.message).toContain("multipart/alternative");
  });

  test("stays quiet when the mail is rendered from data", () => {
    expect(reportModelTextWarnings(report("text/plain", "input.scope.render.data.text"))).toEqual(
      [],
    );
  });

  test("stays quiet for a multipart report", () => {
    expect(
      reportModelTextWarnings(
        report("multipart/alternative", "input.scope.write_report.data.markdown"),
      ),
    ).toEqual([]);
  });

  test("the validator reports it as a warning, not an error", () => {
    const result = validateWorkflowDef({
      name: "Report",
      slug: "report",
      steps: report("text/plain", "input.scope.write_report.data.markdown"),
    });
    expect(result.warnings?.some((w) => w.rule_id === REPORT_MODEL_TEXT_RULE)).toBe(true);
    expect(result.errors.some((e) => e.rule_id === REPORT_MODEL_TEXT_RULE)).toBe(false);
  });
});
