import { describe, expect, test } from "bun:test";
import {
  APPROVAL_PROFILES,
  FIXED_APPROVAL_CLASSES,
  PROFILE_MODES,
  SWITCHABLE_APPROVAL_CLASSES,
} from "@shared/approval-classes";
import { translate } from "@/lib/i18n";
import {
  APPROVAL_CLASSES_ANCHOR,
  ApprovalClassesPanel,
  FIXED_ROWS,
  PRESET_PROFILES,
  SWITCHABLE_ROWS,
} from "./approval-classes";
import { EXTERNAL_APPROVALS_ANCHOR } from "./external-approvals";
import { render } from "./model/settings-fixtures";
import type { ApprovalClassesView } from "./use-approval-classes";
import { withMode } from "./use-approval-classes";

const view = (
  profile: ApprovalClassesView["profile"],
  classes: ApprovalClassesView["classes"] = PROFILE_MODES.standard,
): ApprovalClassesView => ({
  profile,
  classes,
  profiles: PROFILE_MODES,
  fixed: [...FIXED_APPROVAL_CLASSES],
  policy: "approvals.classes",
});

const panel = (shown: ApprovalClassesView, extra: { busy?: boolean; error?: unknown } = {}) => (
  <ApprovalClassesPanel
    view={shown}
    busy={extra.busy ?? false}
    error={extra.error ?? null}
    onProfile={() => {}}
    onMode={() => {}}
    onRetry={() => {}}
  />
);

const pressed = (html: string, testId: string) =>
  new RegExp(
    `data-testid="${testId}"[^>]*aria-checked="true"|aria-checked="true"[^>]*data-testid="${testId}"|data-testid="${testId}"[^>]*data-state="on"|data-state="on"[^>]*data-testid="${testId}"`,
  ).test(html);

describe("how often SubKit asks", () => {
  test("the table covers exactly the kinds the engine knows", () => {
    expect([...SWITCHABLE_ROWS]).toEqual([...SWITCHABLE_APPROVAL_CLASSES]);
    expect([...FIXED_ROWS]).toEqual([...FIXED_APPROVAL_CLASSES]);
    expect([...PRESET_PROFILES]).toEqual([...APPROVAL_PROFILES]);
  });

  for (const locale of ["de", "en"] as const) {
    const t = (key: Parameters<typeof translate>[1]) => translate(locale, key);
    const escaped = (text: string) =>
      text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");

    test(`${locale}: one table with a row per kind, linked rows and fixed rows`, () => {
      const html = render(panel(view("standard")), locale);
      expect(html).toContain(`id="${APPROVAL_CLASSES_ANCHOR}"`);
      expect(html).toContain(t("workspace.approvalClasses.title"));
      expect(html.match(/<table/g)?.length).toBe(1);
      for (const kind of SWITCHABLE_ROWS) {
        expect(html).toContain(`data-testid="approval-classes-row-${kind}"`);
        expect(html).toContain(`data-testid="approval-classes-mode-${kind}-ask"`);
        expect(html).toContain(`data-testid="approval-classes-mode-${kind}-allow"`);
      }
      for (const kind of FIXED_ROWS) {
        expect(html).toContain(`data-testid="approval-classes-fixed-${kind}"`);
        expect(html).not.toContain(`data-testid="approval-classes-mode-${kind}-allow"`);
      }
      expect(html.split(t("workspace.approvalClasses.alwaysAsks")).length - 1).toBe(
        FIXED_ROWS.length,
      );
      for (const row of ["external", "egress"]) {
        expect(html).toContain(`data-testid="approval-classes-linked-${row}"`);
      }
      expect(html).toContain(`href="#${EXTERNAL_APPROVALS_ANCHOR}"`);
      expect(html).toContain(escaped(t("workspace.approvalClasses.askFirstNote")));
    });

    test(`${locale}: every profile shows its own hint`, () => {
      for (const profile of [...PRESET_PROFILES, "custom"] as const) {
        const html = render(panel(view(profile)), locale);
        expect(html).toContain(
          escaped(t(`workspace.approvalClasses.profileHint.${profile}` as never)),
        );
      }
    });
  }

  test("the standard profile is selected and its modes are shown per row", () => {
    const html = render(panel(view("standard")));
    expect(pressed(html, "approval-classes-profile-standard")).toBe(true);
    expect(pressed(html, "approval-classes-profile-quick")).toBe(false);
    expect(pressed(html, "approval-classes-mode-sign_in-allow")).toBe(true);
    expect(pressed(html, "approval-classes-mode-subkit_changes-ask")).toBe(true);
    expect(pressed(html, "approval-classes-mode-subkit_changes-allow")).toBe(false);
  });

  test("a custom mix selects no preset and names itself", () => {
    const html = render(panel(view("custom", { ...PROFILE_MODES.standard, runs: "allow" })), "en");
    for (const profile of PRESET_PROFILES)
      expect(pressed(html, `approval-classes-profile-${profile}`)).toBe(false);
    expect(html).toContain(translate("en", "workspace.approvalClasses.profile.custom"));
    expect(pressed(html, "approval-classes-mode-runs-allow")).toBe(true);
  });

  test("allowing deletion shows a warning in its row; asking shows none", () => {
    for (const locale of ["de", "en"] as const) {
      const warning = translate(locale, "workspace.approvalClasses.deleteWarning");
      const allowed = { ...PROFILE_MODES.quick, delete_revoke: "allow" } as const;
      expect(render(panel(view("quick", allowed)), locale)).toContain(warning);
      expect(render(panel(view("quick", PROFILE_MODES.quick)), locale)).not.toContain(warning);
    }
  });

  test("controls lock while saving and a failed save offers a retry", () => {
    const busy = render(panel(view("standard"), { busy: true }));
    expect(busy).toMatch(
      /data-testid="approval-classes-mode-runs-allow"[^>]*disabled|disabled=""[^>]*data-testid="approval-classes-mode-runs-allow"/,
    );
    const failed = render(panel(view("standard"), { error: new Error("boom") }));
    expect(failed).toContain('data-testid="approval-classes-failed"');
    expect(failed).toContain('data-testid="approval-classes-retry"');
  });

  test("changing one row sends the full map with only that row changed", () => {
    expect(withMode(PROFILE_MODES.standard, "runs", "allow")).toEqual({
      classes: { ...PROFILE_MODES.standard, runs: "allow" },
    });
  });

  test("the anchor matches the link on the approval page and in the ask-first note", () => {
    expect(APPROVAL_CLASSES_ANCHOR).toBe("approval-classes");
  });
});
