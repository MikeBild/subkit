import { expect } from "bun:test";
import type { TenantBranding } from "@/api/tenant-branding";
import type { Locale } from "@/lib/i18n";
import { type Journey, journeys, mount } from "./journey-fixtures";

const isolated = journeys(import.meta.path);

const SUBTITLE = "Customer care for the northern region";

const branding = (overrides: Partial<TenantBranding> = {}): TenantBranding => ({
  configured: true,
  revision: 3,
  display_name: null,
  subtitle: SUBTITLE,
  palette: "teal",
  logos: { light: false, dark: false },
  app_icon: false,
  app_icon_urls: { icon_192: null, icon_512: null },
  logo_urls: { light: null, dark: null },
  ...overrides,
});

const open = (
  value: TenantBranding | undefined,
  { locale = "en", installation = false }: { locale?: Locale; installation?: boolean } = {},
) =>
  mount("/chat", {
    locale,
    installation,
    bootstrap: value ? { branding: value } : {},
  });

const rail = (app: Journey) => {
  const element = app.dom.window.document.querySelector<HTMLElement>('[data-slot="app-rail"]');
  if (!element) throw new Error("the navigation rail is missing");
  return element;
};

const readable = (element: Element | null) => {
  expect(element).not.toBeNull();
  expect(element?.closest("[aria-hidden=true],[hidden]")).toBeNull();
  return (element?.textContent ?? "").replace(/\s+/g, " ").trim();
};

for (const locale of ["de", "en"] as const)
  isolated(
    `bug 1775: the browser shows the subtitle and the SubKit credit in ${locale}`,
    async () => {
      const app = await open(branding(), { locale });
      const switcher = app.find("workspace-switcher");
      const subtitle = app.find("branding-subtitle-line");
      expect(readable(subtitle)).toBe(SUBTITLE);
      expect(subtitle?.getAttribute("title")).toBe(SUBTITLE);
      expect(rail(app).contains(subtitle)).toBe(true);
      if (!switcher || !subtitle) throw new Error("the switcher or the subtitle is missing");
      expect(
        switcher.compareDocumentPosition(subtitle) &
          app.dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(app.findAll("branding-attribution")).toHaveLength(1);
      expect(readable(app.find("branding-attribution"))).toBe("powered by SubKit");
      expect(rail(app).contains(app.find("branding-attribution"))).toBe(true);
      expect(app.missingKeys()).toEqual([]);
    },
  );

isolated(
  "bug 1775: branding without a subtitle keeps the credit and adds no empty line",
  async () => {
    const app = await open(branding({ subtitle: null }));
    expect(app.find("branding-subtitle-line")).toBeNull();
    expect(readable(app.find("branding-attribution"))).toBe("powered by SubKit");
  },
);

isolated("bug 1775: an installed app carries one subtitle and one SubKit credit", async () => {
  const app = await open(branding(), { installation: true });
  expect(rail(app).textContent?.split(SUBTITLE)).toHaveLength(2);
  expect(app.findAll("branding-attribution")).toHaveLength(1);
});

for (const [state, value] of [
  ["no branding", undefined],
  ["reset branding", branding({ configured: false, subtitle: null, palette: null })],
] as const)
  isolated(`bug 1775: a workspace with ${state} shows only the switcher`, async () => {
    const app = await open(value);
    expect(app.find("workspace-switcher")).not.toBeNull();
    expect(app.find("branding-subtitle-line")).toBeNull();
    expect(app.find("branding-attribution")).toBeNull();
    expect(app.text()).not.toContain("powered by");
  });

isolated("bug 1814: the subtitle and the SubKit credit use a size of the type scale", async () => {
  const app = await open(branding());
  for (const testId of ["branding-subtitle-line", "branding-attribution"]) {
    const classes = [...(app.find(testId)?.classList ?? [])];
    expect(classes, testId).toContain("text-xs");
    expect(
      classes.filter((name) => name.startsWith("text-[")),
      testId,
    ).toEqual([]);
  }
});
