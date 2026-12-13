import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SETUP_KEY } from "@/api/setup";
import { render } from "@/components/cockpit/patterns/test-utils";
import { translate } from "@/lib/i18n";
import { AskFirstSwitch, MCP_CHANGES_SETTING_PATH } from "./ask-first-switch";
import { followsWorkspace } from "./use-ask-first";

function shown(
  askBeforeWriting: boolean | null,
  locale: "de" | "en" = "de",
  extra: { chosen?: boolean; workspace?: boolean } = {},
): string {
  const client = new QueryClient();
  if (askBeforeWriting !== null)
    client.setQueryData(SETUP_KEY, {
      ask_before_writing: askBeforeWriting,
      ask_before_writing_chosen: extra.chosen ?? true,
      workspace_mcp_changes_without_grant: extra.workspace ?? false,
    });
  return render(
    <QueryClientProvider client={client}>
      <AskFirstSwitch />
    </QueryClientProvider>,
    locale,
  );
}

describe("ask before writing", () => {
  test("the switch names the rule and what still runs without a question", () => {
    const html = shown(false);
    expect(html).toContain("Vor dem Schreiben fragen");
    expect(html).toContain("Lesen folgt den Leseregeln");
    expect(html).toContain("Egress-Regeln");
    expect(shown(false, "en")).toContain("Ask before writing");
  });

  test("the switch reads the stored choice", () => {
    expect(shown(true)).toContain('aria-checked="true"');
    expect(shown(false)).toContain('aria-checked="false"');
  });

  test("the switch stays locked until the choice has loaded", () => {
    expect(shown(null)).toMatch(
      /data-testid="settings-rules-ask-first-switch"[^>]*disabled|disabled=""[^>]*data-testid="settings-rules-ask-first-switch"/,
    );
  });

  test("an inherited default follows the workspace when AI client changes run without asking", () => {
    for (const locale of ["de", "en"] as const) {
      const html = shown(true, locale, { chosen: false, workspace: true });
      expect(html).toContain('data-testid="settings-rules-ask-first-follows-workspace"');
      expect(html).toContain(translate(locale, "rules.askFirst.followsWorkspace"));
      expect(html).toContain("#mcp-change-approvals");
      expect(html).toContain('aria-checked="false"');
    }
    expect(MCP_CHANGES_SETTING_PATH).toBe("/settings?area=rules#mcp-change-approvals");
  });

  test("a personal choice and a workspace without the setting keep the normal display", () => {
    const chosen = shown(true, "de", { chosen: true, workspace: true });
    expect(chosen).not.toContain("settings-rules-ask-first-follows-workspace");
    expect(chosen).toContain('aria-checked="true"');
    const plain = shown(true, "de", { chosen: false, workspace: false });
    expect(plain).not.toContain("settings-rules-ask-first-follows-workspace");
    expect(plain).toContain('aria-checked="true"');
  });

  test("only an inherited value under the workspace setting follows the workspace", () => {
    expect(
      followsWorkspace({
        ask_before_writing_chosen: false,
        workspace_mcp_changes_without_grant: true,
      }),
    ).toBe(true);
    expect(
      followsWorkspace({
        ask_before_writing_chosen: true,
        workspace_mcp_changes_without_grant: true,
      }),
    ).toBe(false);
    expect(
      followsWorkspace({
        ask_before_writing_chosen: false,
        workspace_mcp_changes_without_grant: false,
      }),
    ).toBe(false);
    expect(followsWorkspace(undefined)).toBe(false);
  });
});
