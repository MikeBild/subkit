import { describe, expect, test } from "bun:test";
import { SettingsRowSkeleton } from "@ui/molecules/settings-row";
import { render } from "@/components/cockpit/patterns/test-utils";
import { translate } from "@/lib/i18n";
import { ExternalApprovalsSkeleton } from "./external-approvals";
import { SetupSectionSkeleton } from "./setup-section";
import { BrandingFormSkeleton } from "./ui/branding-form";
import { CategoryChipsSkeleton } from "./ui/package-dialogs";
import { AreaListSkeleton } from "./ui/settings-area-list";
import { RuleRowsSkeleton } from "./ui/settings-rules";

const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("settings loading keeps the loaded layout", () => {
  test("a guided area draws one question card per question with bordered setting rows", () => {
    const html = render(<AreaListSkeleton area="access" />);
    expect(count(html, "grid gap-3 rounded-xl border bg-background p-4 sm:p-5")).toBe(4);
    expect(html).toContain("@container/settings-panel overflow-hidden rounded-lg border");
    expect(count(html, 'data-slot="settings-row-skeleton"')).toBe(7);
    expect(html).not.toContain("settings-rows-skeleton");
  });

  test("the setup section keeps its open button and one row per answer", () => {
    const html = render(<SetupSectionSkeleton />);
    expect(html).toContain('data-testid="settings-setup-open"');
    expect(html).toContain("divide-y py-1");
    expect(count(html, "size-8 shrink-0 rounded-lg")).toBeGreaterThan(2);
  });

  test("external approvals keep heading, help, search and select rows", () => {
    const html = render(<ExternalApprovalsSkeleton />);
    expect(html).toContain(translate("de", "workspace.approvals.title"));
    expect(html).toContain(translate("de", "workspace.approvals.help"));
    expect(html).toContain("w-full rounded-md border bg-background px-3 py-2 text-sm");
    expect(count(html, "border-b py-2")).toBe(4);
  });

  test("a single switch row stands in for the MCP change approval", () => {
    const html = render(<SettingsRowSkeleton icon />);
    expect(count(html, 'data-slot="settings-row-skeleton"')).toBe(1);
    expect(html).toContain("size-8 shrink-0 rounded-lg");
    expect(html).toContain("h-5 w-9 rounded-full");
  });

  test("rules, branding and package categories draw their own shapes", () => {
    const rules = render(<RuleRowsSkeleton />);
    expect(rules).toContain("grid gap-2.5 py-3");
    expect(count(rules, "h-6 w-")).toBe(9);
    const branding = render(<BrandingFormSkeleton />, "en");
    expect(branding).toContain(translate("en", "branding.preview"));
    expect(count(branding, "flex h-64 min-w-0 flex-col rounded-lg border bg-background p-2")).toBe(
      3,
    );
    const chips = render(<CategoryChipsSkeleton />);
    expect(count(chips, "flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2")).toBe(6);
  });
});
