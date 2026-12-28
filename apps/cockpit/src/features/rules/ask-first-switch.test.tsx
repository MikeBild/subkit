import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SETUP_KEY } from "@/api/setup";
import { render } from "@/components/cockpit/patterns/test-utils";
import { translate } from "@/lib/i18n";
import { APPROVAL_CLASSES_SETTING_PATH, AskFirstSwitch } from "./ask-first-switch";
import { askFirstShown } from "./use-ask-first";

function shown(
  stored: { ask_before_writing: boolean; ask_before_writing_chosen: boolean } | null,
  locale: "de" | "en" = "de",
  workspaceLink = false,
): string {
  const client = new QueryClient();
  if (stored !== null) client.setQueryData(SETUP_KEY, stored);
  return render(
    <QueryClientProvider client={client}>
      <AskFirstSwitch workspaceLink={workspaceLink} />
    </QueryClientProvider>,
    locale,
  );
}

const chosen = (on: boolean) => ({ ask_before_writing: on, ask_before_writing_chosen: true });
const inherited = { ask_before_writing: true, ask_before_writing_chosen: false };

describe("ask before writing", () => {
  test("the switch names the rule and what still runs without a question", () => {
    const html = shown(chosen(false));
    expect(html).toContain("Vor dem Schreiben fragen");
    expect(html).toContain("gelten eigene Regeln");
    expect(html).toContain("Daten für KI-Clients");
    expect(shown(chosen(false), "en")).toContain("Ask before writing");
  });

  test("a personal choice shows as chosen and offers to follow the workspace again", () => {
    for (const locale of ["de", "en"] as const) {
      const on = shown(chosen(true), locale);
      expect(on).toContain('aria-checked="true"');
      expect(on).toContain('data-testid="settings-rules-ask-first-chosen"');
      expect(on).toContain(translate(locale, "rules.askFirst.followWorkspace"));
      expect(on).not.toContain("settings-rules-ask-first-follows-workspace");
      const off = shown(chosen(false), locale);
      expect(off).toContain('aria-checked="false"');
      expect(off).toContain('data-testid="settings-rules-ask-first-follow-workspace"');
    }
  });

  test("an inherited value shows what applies and says the workspace decides", () => {
    for (const locale of ["de", "en"] as const) {
      const html = shown(inherited, locale);
      expect(html).toContain('aria-checked="true"');
      expect(html).toContain('data-testid="settings-rules-ask-first-follows-workspace"');
      expect(html).not.toContain("settings-rules-ask-first-chosen");
    }
  });

  test("only administrators get the link to the workspace setting", () => {
    expect(shown(inherited, "de", false)).not.toContain("settings-rules-ask-first-open-workspace");
    const admin = shown(inherited, "de", true);
    expect(admin).toContain('data-testid="settings-rules-ask-first-open-workspace"');
    expect(admin).toContain("#approval-classes");
    expect(APPROVAL_CLASSES_SETTING_PATH).toBe("/settings?area=rules#approval-classes");
  });

  test("the switch stays locked and says nothing until the choice has loaded", () => {
    const html = shown(null);
    expect(html).toMatch(
      /data-testid="settings-rules-ask-first-switch"[^>]*disabled|disabled=""[^>]*data-testid="settings-rules-ask-first-switch"/,
    );
    expect(html).not.toContain("settings-rules-ask-first-follows-workspace");
    expect(html).not.toContain("settings-rules-ask-first-chosen");
  });

  test("the shown state is the value that applies, and only a choice stops following the workspace", () => {
    expect(askFirstShown(inherited)).toEqual({ askFirst: true, followsWorkspace: true });
    expect(askFirstShown({ ask_before_writing: false, ask_before_writing_chosen: false })).toEqual({
      askFirst: false,
      followsWorkspace: true,
    });
    expect(askFirstShown(chosen(true))).toEqual({ askFirst: true, followsWorkspace: false });
    expect(askFirstShown(chosen(false))).toEqual({ askFirst: false, followsWorkspace: false });
    expect(askFirstShown(undefined)).toEqual({ askFirst: false, followsWorkspace: false });
  });
});
