import { describe, expect, test } from "bun:test";
import { translate } from "@/lib/i18n";
import { MCP_CHANGES_ANCHOR, McpChangeApprovalsPanel } from "./mcp-change-approvals";
import { render } from "./model/settings-fixtures";

const panel = (on: boolean, extra: { busy?: boolean; error?: unknown } = {}) => (
  <McpChangeApprovalsPanel
    on={on}
    busy={extra.busy ?? false}
    error={extra.error ?? null}
    onChange={() => {}}
    onRetry={() => {}}
  />
);

describe("setting for changes from AI clients", () => {
  for (const locale of ["de", "en"] as const) {
    const t = (key: Parameters<typeof translate>[1]) => translate(locale, key);
    const escaped = (text: string) => text.replaceAll("&", "&amp;");

    test(`${locale}: names what it covers and what always asks`, () => {
      const html = render(panel(false), locale);
      expect(html).toContain(t("workspace.mcpChanges.label"));
      expect(html).toContain(escaped(t("workspace.mcpChanges.covers")));
      expect(html).toContain(escaped(t("workspace.mcpChanges.alwaysAsks")));
      expect(html).toContain(t("workspace.mcpChanges.off"));
      expect(html).not.toContain(t("workspace.mcpChanges.on"));
    });

    test(`${locale}: the switch reflects the stored value and has a stable anchor`, () => {
      const off = render(panel(false), locale);
      const on = render(panel(true), locale);
      expect(off).toContain(`id="${MCP_CHANGES_ANCHOR}"`);
      expect(off).toContain('data-testid="settings-mcp-changes-switch"');
      expect(off).toMatch(/aria-checked="false"/);
      expect(on).toMatch(/aria-checked="true"/);
      expect(on).toContain(t("workspace.mcpChanges.on"));
    });
  }

  test("the switch is disabled while saving and a failed save offers a retry", () => {
    expect(render(panel(false, { busy: true }))).toMatch(
      /data-testid="settings-mcp-changes-switch"[^>]*disabled|disabled=""[^>]*data-testid="settings-mcp-changes-switch"/,
    );
    const failed = render(panel(true, { error: new Error("boom") }));
    expect(failed).toContain('data-testid="settings-mcp-changes-failed"');
    expect(failed).toContain('data-testid="settings-mcp-changes-retry"');
  });

  test("the anchor matches the link on the approval page", () => {
    expect(MCP_CHANGES_ANCHOR).toBe("mcp-change-approvals");
  });
});
